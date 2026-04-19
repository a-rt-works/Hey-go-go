"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { cn, formatSeconds } from "@/lib/utils";
import { Pause, Play, RotateCcw, SkipForward } from "lucide-react";

interface Props {
  /** Total seconds the timer should count down. */
  seconds: number;
  /** Called once when the timer naturally reaches 0. */
  onComplete: (elapsed: number) => void;
  /** Called if the user manually ends the timer early. */
  onEndEarly?: (elapsed: number) => void;
  label?: string;
  /** Autostart on mount. Defaults to false so the user presses Start. */
  autoStart?: boolean;
  /** Color accent, defaults to primary. */
  accent?: "primary" | "rest";
}

export function CountdownTimer({ seconds, onComplete, onEndEarly, label, autoStart = false, accent = "primary" }: Props) {
  const [remaining, setRemaining] = useState(seconds);
  const [running, setRunning] = useState(autoStart);
  const completedRef = useRef(false);

  // Reset when target seconds change (next set/rest).
  useEffect(() => {
    setRemaining(seconds);
    completedRef.current = false;
    setRunning(autoStart);
  }, [seconds, autoStart]);

  useEffect(() => {
    if (!running) return;
    const start = performance.now();
    const startValue = remaining;
    let raf = 0;
    const tick = () => {
      const elapsed = (performance.now() - start) / 1000;
      const next = Math.max(0, startValue - elapsed);
      setRemaining(next);
      if (next <= 0) {
        if (!completedRef.current) {
          completedRef.current = true;
          onComplete(seconds);
        }
        return;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
    // We intentionally only depend on `running` so pausing preserves the snapshot.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [running]);

  const pct = seconds > 0 ? (remaining / seconds) * 100 : 0;
  const circumference = 2 * Math.PI * 120;
  const dash = (pct / 100) * circumference;

  const urgent = remaining <= 5 && remaining > 0 && running;

  const stroke = accent === "rest" ? "var(--success)" : "var(--primary)";

  return (
    <div className="flex flex-col items-center gap-6">
      {label && <div className="text-sm font-medium uppercase tracking-wider text-[var(--muted-foreground)]">{label}</div>}
      <div className={cn("relative", urgent && "pulse-ring rounded-full")}>
        <svg width={280} height={280} viewBox="0 0 280 280" className="-rotate-90">
          <circle cx={140} cy={140} r={120} strokeWidth={16} stroke="var(--secondary)" fill="none" />
          <circle
            cx={140}
            cy={140}
            r={120}
            strokeWidth={16}
            stroke={stroke}
            fill="none"
            strokeLinecap="round"
            strokeDasharray={`${circumference} ${circumference}`}
            strokeDashoffset={circumference - dash}
            style={{ transition: running ? "stroke-dashoffset 120ms linear" : "none" }}
          />
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <div
            className={cn(
              "font-mono font-bold tabular-nums",
              urgent ? "text-[var(--destructive)] text-7xl" : "text-6xl"
            )}
          >
            {formatSeconds(remaining)}
          </div>
          <div className="text-xs text-[var(--muted-foreground)] mt-1">of {formatSeconds(seconds)}</div>
        </div>
      </div>

      <div className="flex items-center gap-3">
        {!running ? (
          <Button size="xl" onClick={() => setRunning(true)}>
            <Play className="h-5 w-5" /> Start
          </Button>
        ) : (
          <Button size="xl" variant="outline" onClick={() => setRunning(false)}>
            <Pause className="h-5 w-5" /> Pause
          </Button>
        )}
        <Button
          size="xl"
          variant="ghost"
          onClick={() => {
            setRunning(false);
            setRemaining(seconds);
            completedRef.current = false;
          }}
          aria-label="Reset"
        >
          <RotateCcw className="h-5 w-5" />
        </Button>
        <Button
          size="xl"
          variant="secondary"
          onClick={() => {
            const elapsed = seconds - remaining;
            setRunning(false);
            if (!completedRef.current) {
              completedRef.current = true;
              (onEndEarly ?? onComplete)(elapsed);
            }
          }}
        >
          <SkipForward className="h-5 w-5" /> Done
        </Button>
      </div>
    </div>
  );
}
