// A camera view that reads a barcode or a QR code. It uses the browser's own detector, so no picture leaves the device.
import { useEffect, useRef, useState } from "react";
import { Alert, Button, Group, Modal, Stack, Text, TextInput } from "@mantine/core";

interface Detector { detect: (source: HTMLVideoElement) => Promise<{ rawValue: string }[]> }
type DetectorClass = new (options: { formats: string[] }) => Detector;
const detectorClass = () => (globalThis as unknown as { BarcodeDetector?: DetectorClass }).BarcodeDetector;

/** Whether this device can read codes with its camera inside the app. */
export const canScan = () => !!detectorClass() && !!navigator.mediaDevices?.getUserMedia;

export function Scanner({ title, formats, typedLabel, typedPlaceholder, onResult, onClose }: {
  title: string; formats: string[]; typedLabel: string; typedPlaceholder: string; onResult: (text: string) => void; onClose: () => void;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const [problem, setProblem] = useState(canScan() ? "" : "This device cannot read codes with the camera inside the app.");
  const [typed, setTyped] = useState("");

  useEffect(() => {
    const Class = detectorClass();
    if (!Class || !navigator.mediaDevices?.getUserMedia) return;
    let stream: MediaStream | null = null;
    let stopped = false;
    let timer = 0;
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
        if (stopped) return stream.getTracks().forEach((t) => t.stop());
        const el = video.current!;
        el.srcObject = stream;
        await el.play();
        const detector = new Class({ formats });
        const look = async () => {
          if (stopped) return;
          const found = await detector.detect(el).catch(() => []);
          if (found[0]?.rawValue) return onResult(found[0].rawValue);
          timer = window.setTimeout(look, 250);
        };
        look();
      } catch {
        setProblem("The app could not use the camera. Allow the camera for this app, or type the code.");
      }
    })();
    return () => { stopped = true; clearTimeout(timer); stream?.getTracks().forEach((t) => t.stop()); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <Modal opened onClose={onClose} zIndex={400} title={<Text fw={800} fz="lg">{title}</Text>}>
      <Stack>
        {problem
          ? <Alert color="orange" variant="light">{problem}</Alert>
          : <video ref={video} muted playsInline style={{ width: "100%", borderRadius: 12, background: "#000", aspectRatio: "4 / 3", objectFit: "cover" }} />}
        <Group align="flex-end" wrap="nowrap">
          <TextInput style={{ flex: 1 }} label={typedLabel} placeholder={typedPlaceholder} value={typed} onChange={(e) => setTyped(e.currentTarget.value)}
            onKeyDown={(e) => e.key === "Enter" && typed.trim() && onResult(typed.trim())} />
          <Button disabled={!typed.trim()} onClick={() => onResult(typed.trim())}>Use</Button>
        </Group>
      </Stack>
    </Modal>
  );
}
