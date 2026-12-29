import { useCallback, useEffect, useRef, useState } from "react";
import { useI18n } from "../i18n/react";
import { speechRecognition, type SpeechRecognitionLike } from "./speech";

export type SentenceSpeech = {
  // "starting" lasts from the tap until the engine really listens: the browser
  // may take a few seconds to load the model or ask for the microphone.
  phase: "idle" | "starting" | "listening";
  liveText: string;
  toggle: () => void;
};

/**
 * One spoken sentence. The words show while they are being said, and the whole
 * sentence is handed over once, when the engine stops, so the caller can parse
 * it without another tap.
 */
export function useSentenceSpeech({ onSentence, onError }: Readonly<{
  onSentence: (sentence: string) => void;
  onError: (message: string) => void;
}>): SentenceSpeech {
  const { t } = useI18n();
  const [phase, setPhase] = useState<SentenceSpeech["phase"]>("idle");
  const [liveText, setLiveText] = useState("");
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  // The engine outlives several renders, so it reads the callbacks from here.
  const handlers = useRef({ onSentence, onError });
  handlers.current = { onSentence, onError };

  useEffect(() => () => {
    const recognition = recognitionRef.current;
    recognitionRef.current = null;
    if (!recognition) return;
    // Leaving the page must not parse a sentence nobody will see.
    recognition.onend = null;
    recognition.onresult = null;
    recognition.stop();
  }, []);

  const start = useCallback((recognition: SpeechRecognitionLike) => {
    let heard = "";
    let failed = false;
    recognition.lang = "zh-TW";
    recognition.interimResults = true;
    recognition.onstart = () => setPhase("listening");
    recognition.onresult = (event) => {
      heard = Array.from(event.results, (result) => result[0]?.transcript ?? "").join("").trim();
      setLiveText(heard);
    };
    recognition.onerror = (event) => {
      if (event?.error === "aborted") return;
      failed = true;
      const denied = event?.error === "not-allowed" || event?.error === "service-not-allowed";
      if (denied) handlers.current.onError(t("ai.micDenied"));
      else handlers.current.onError(event?.error === "no-speech" ? t("ai.nothingHeard") : t("ai.speechFailed"));
    };
    recognition.onend = () => {
      setPhase("idle");
      setLiveText("");
      // Words that were already heard count even when the engine failed at the
      // end; losing a spoken sentence is worse than checking a partial one.
      if (heard) handlers.current.onSentence(heard);
      else if (!failed) handlers.current.onError(t("ai.nothingHeard"));
    };
    recognitionRef.current = recognition;
    recognition.start();
  }, [t]);

  const toggle = () => {
    if (phase !== "idle") {
      recognitionRef.current?.stop();
      return;
    }
    const Recognition = speechRecognition();
    if (!Recognition) {
      onError(t("ai.speechUnsupported"));
      return;
    }
    setLiveText("");
    setPhase("starting");
    try {
      // A warm instance hears sooner, but some engines refuse to restart one.
      start(recognitionRef.current ?? new Recognition());
    } catch {
      start(new Recognition());
    }
  };

  return { phase, liveText, toggle };
}
