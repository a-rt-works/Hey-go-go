//! Run the local Claude Code command (`claude -p`) to get structured output.
//!
//! Desktop apps start with a short PATH, so this module finds the `claude` command
//! in the person's login shell and in the places the installers use.

use anyhow::{bail, Context, Result};
use once_cell::sync::OnceCell;
use serde_json::Value;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use tokio::io::AsyncWriteExt;
use tokio::process::Command;

const TIMEOUT_SECS: u64 = 300;

/// The PATH of the person's login shell, read once.
fn shell_path() -> &'static str {
    static CELL: OnceCell<String> = OnceCell::new();
    CELL.get_or_init(|| {
        let base = std::env::var("PATH").unwrap_or_default();
        let shell = std::env::var("SHELL").unwrap_or_else(|_| "/bin/zsh".into());
        let out = std::process::Command::new(&shell)
            .args(["-ilc", "printf '__HGG__%s__HGG__' \"$PATH\""])
            .stdin(Stdio::null())
            .stderr(Stdio::null())
            .output();
        let from_shell = out
            .ok()
            .and_then(|o| {
                let s = String::from_utf8_lossy(&o.stdout).to_string();
                let a = s.find("__HGG__")? + 7;
                let b = s[a..].find("__HGG__")? + a;
                Some(s[a..b].to_string())
            })
            .unwrap_or_default();
        let home = std::env::var("HOME").unwrap_or_default();
        let extra = [
            format!("{home}/.local/bin"),
            format!("{home}/.claude/local"),
            "/opt/homebrew/bin".into(),
            "/usr/local/bin".into(),
        ];
        [from_shell, base, extra.join(":")].into_iter().filter(|s| !s.is_empty()).collect::<Vec<_>>().join(":")
    })
}

/// Find the `claude` command. `override_path` wins when it points at a file.
pub fn find(override_path: &str) -> Option<PathBuf> {
    let o = override_path.trim();
    if !o.is_empty() {
        let p = PathBuf::from(o);
        return p.is_file().then_some(p);
    }
    shell_path().split(':').map(|d| Path::new(d).join("claude")).find(|p| p.is_file())
}

/// The version string of the command, as a quick check that it runs.
pub async fn version(path: &Path) -> Result<String> {
    let out = Command::new(path).arg("--version").env("PATH", shell_path()).output().await?;
    if !out.status.success() {
        bail!("`claude --version` failed");
    }
    Ok(String::from_utf8_lossy(&out.stdout).trim().to_string())
}

/// Run one headless Claude Code request and return its structured output.
pub async fn run(path: &Path, model: &str, system: &str, prompt: &str, stdin: &str, schema: Value, web: bool) -> Result<Value> {
    run_with_tools(path, model, system, prompt, stdin, schema, if web { "WebFetch" } else { "" }).await
}

/// Like `run`, with one named tool allowed. An empty name allows no tools.
pub async fn run_with_tools(path: &Path, model: &str, system: &str, prompt: &str, stdin: &str, schema: Value, tool: &str) -> Result<Value> {
    let mut cmd = Command::new(path);
    cmd.arg("-p")
        .arg(prompt)
        .args(["--output-format", "json", "--no-session-persistence"])
        .arg("--json-schema")
        .arg(schema.to_string())
        .arg("--system-prompt")
        .arg(system);
    if !tool.is_empty() {
        cmd.args(["--tools", tool, "--allowedTools", tool]);
    } else {
        cmd.args(["--tools", ""]);
    }
    if !model.trim().is_empty() {
        cmd.args(["--model", model.trim()]);
    }
    // Run in a neutral folder so no project settings or CLAUDE.md files apply.
    cmd.current_dir(std::env::temp_dir())
        .env("PATH", shell_path())
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true);

    let mut child = cmd.spawn().context("Could not start Claude Code")?;
    if let Some(mut input) = child.stdin.take() {
        input.write_all(stdin.as_bytes()).await?;
        drop(input);
    }
    let out = tokio::time::timeout(std::time::Duration::from_secs(TIMEOUT_SECS), child.wait_with_output())
        .await
        .context("Claude Code took too long to answer")??;

    let stdout = String::from_utf8_lossy(&out.stdout);
    let reply: Value = match serde_json::from_str(stdout.trim()) {
        Ok(v) => v,
        Err(_) => {
            let err = String::from_utf8_lossy(&out.stderr);
            let msg = if err.trim().is_empty() { stdout.trim().to_string() } else { err.trim().to_string() };
            bail!("Claude Code failed: {}", msg.chars().take(400).collect::<String>());
        }
    };
    if reply["is_error"] == true {
        let msg = reply["result"].as_str().unwrap_or("unknown error");
        bail!("Claude Code error: {msg}");
    }
    if reply["structured_output"].is_object() {
        return Ok(reply["structured_output"].clone());
    }
    let text = reply["result"].as_str().unwrap_or_default();
    serde_json::from_str(text).context("Claude Code's reply did not match the expected format")
}
