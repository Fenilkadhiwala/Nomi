type NativeRecognizer =
  typeof import("expo-speech-recognition").ExpoSpeechRecognitionModule;
export type Recognizer = Pick<
  NativeRecognizer,
  | "supportsOnDeviceRecognition"
  | "requestMicrophonePermissionsAsync"
  | "start"
  | "stop"
  | "abort"
  | "addListener"
>;

const unavailable =
  "On-device dictation is unavailable. Check your phone’s speech settings or use the keyboard.";

export function startDictation(
  recognizer: Recognizer,
  ui: {
    phase: (value: "listening" | "finished") => void;
    transcript: (text: string) => void;
    error: (message: string) => void;
  },
) {
  let closed = false;
  let running = false;
  const listeners = [
    recognizer.addListener("start", () => ui.phase("listening")),
    recognizer.addListener("result", (event) => {
      const value = event.results[0]?.transcript.trim();
      if (value) ui.transcript(value.slice(0, 10000));
    }),
    recognizer.addListener("error", (event) => {
      ui.error(
        event.error === "no-speech"
          ? "I didn’t hear anything. Try again."
          : unavailable,
      );
      ui.phase("finished");
    }),
    recognizer.addListener("end", () => {
      running = false;
      ui.phase("finished");
    }),
  ];

  async function start() {
    try {
      if (!recognizer.supportsOnDeviceRecognition())
        return ui.error(unavailable);
      const permission = await recognizer.requestMicrophonePermissionsAsync();
      if (closed) return;
      if (!permission.granted)
        return ui.error(
          "To dictate a message, allow microphone access in your phone’s settings.",
        );
      running = true;
      recognizer.start({
        lang: Intl.DateTimeFormat().resolvedOptions().locale,
        requiresOnDeviceRecognition: true,
        interimResults: true,
        continuous: false,
        recordingOptions: { persist: false },
      });
    } catch {
      if (!closed) ui.error(unavailable);
    }
  }

  void start();
  return () => {
    if (closed) return;
    closed = true;
    listeners.forEach((listener) => listener.remove());
    if (running) recognizer.abort();
  };
}
