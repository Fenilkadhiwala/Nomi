import { useEffect, useState } from "react";
import { AppState, Keyboard, Platform } from "react-native";
import { requireOptionalNativeModule } from "expo";
import { AtSign, Mic, Square } from "lucide-react-native";
import { useTheme } from "./ThemeProvider";
import { Btn, ErrorText, Hint, Sheet, T, Tool } from "./ui";

import { startDictation, type Recognizer } from "./dictationSession";

// Older Android versions cannot guarantee a local recognizer. Expo Go also
// lacks this module. Both keep the mention shortcut and keyboard input.
const speech =
  Platform.OS === "ios" || (Platform.OS === "android" && Platform.Version >= 33)
    ? requireOptionalNativeModule<Recognizer>("ExpoSpeechRecognition")
    : null;

export function Dictation({
  mention,
  insert,
}: {
  mention: () => void;
  insert: (text: string) => void;
}) {
  const { c } = useTheme();
  const [opened, show] = useState(false);
  if (!speech)
    return (
      <Tool
        label="Mention someone"
        icon={AtSign}
        color={c.sub}
        onPress={mention}
      />
    );
  return (
    <>
      <Tool
        label="Dictate message"
        icon={Mic}
        color={c.sub}
        onPress={() => {
          Keyboard.dismiss();
          show(true);
        }}
      />
      {opened && (
        <DictationSheet recognizer={speech} close={show} insert={insert} />
      )}
    </>
  );
}

function DictationSheet({
  recognizer,
  close,
  insert,
}: {
  recognizer: Recognizer;
  close: (open: false) => void;
  insert: (text: string) => void;
}) {
  const [transcript, setTranscript] = useState("");
  const [phase, setPhase] = useState<"starting" | "listening" | "finished">(
    "starting",
  );
  const [error, fail] = useState("");
  useEffect(() => {
    const cancel = startDictation(recognizer, {
      phase: setPhase,
      transcript: setTranscript,
      error: fail,
    });
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "background") {
        cancel();
        close(false);
      }
    });
    return () => {
      subscription.remove();
      cancel();
    };
  }, [recognizer, close]);

  return (
    <Sheet title="Dictate message" close={() => close(false)}>
      <ErrorText message={error} />
      {!error && (
        <T>
          {transcript ||
            (phase === "starting"
              ? "Starting…"
              : phase === "listening"
                ? "Listening…"
                : "I didn’t hear anything. Try again.")}
        </T>
      )}
      {phase === "listening" && (
        <Btn tone="soft" icon={Square} onPress={() => recognizer.stop()}>
          Stop
        </Btn>
      )}
      {!!transcript && !error && phase === "finished" && (
        <Btn
          onPress={() => {
            close(false);
            insert(transcript);
          }}
        >
          Use text
        </Btn>
      )}
      <Hint>You can edit your message before sending.</Hint>
    </Sheet>
  );
}
