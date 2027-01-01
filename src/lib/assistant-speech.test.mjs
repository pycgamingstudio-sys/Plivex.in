import test from "node:test";
import assert from "node:assert/strict";
import { getAssistantSpeechLanguage, normalizeAssistantSpeechText } from "./assistant-speech.mjs";

test("selects Hindi voice for Devanagari replies", () => {
  assert.equal(getAssistantSpeechLanguage("आपका भुगतान प्राप्त हो गया है", "en-US"), "hi-IN");
});

test("respects Hindi browser preference for Roman Hindi/Hinglish", () => {
  assert.equal(getAssistantSpeechLanguage("Aapka invoice ready hai", "hi-IN"), "hi-IN");
});

test("uses Indian English for English replies on an English browser", () => {
  assert.equal(getAssistantSpeechLanguage("Your invoice is ready", "en-US"), "en-IN");
});

test("preserves other browser languages when no Hindi script is present", () => {
  assert.equal(getAssistantSpeechLanguage("Bonjour", "fr-FR"), "fr-FR");
});

test("normalizes and bounds speech text without changing meaningful content", () => {
  assert.equal(normalizeAssistantSpeechText("  Hello" + String.fromCharCode(0) + " world  "), "Hello world");
  assert.equal(normalizeAssistantSpeechText("abcdef", 3), "abc");
  assert.equal(normalizeAssistantSpeechText(null), "");
});

test("replaces interim voice transcript instead of appending duplicate recognition results", async () => {
  const { mergeAssistantVoiceTranscript } = await import("./assistant-speech.mjs");
  const results = [{ 0: { transcript: "invoice banao" } }, { 0: { transcript: "kal ke liye" } }];
  assert.equal(mergeAssistantVoiceTranscript("Mere liye", results), "Mere liye invoice banao kal ke liye");
  assert.equal(mergeAssistantVoiceTranscript("Mere liye", results), "Mere liye invoice banao kal ke liye");
  assert.equal(mergeAssistantVoiceTranscript("", []), "");
});

test("detects common Roman Hindi/Hinglish even when browser preference is English", () => {
  assert.equal(getAssistantSpeechLanguage("Mera invoice dikhao", "en-US"), "hi-IN");
  assert.equal(getAssistantSpeechLanguage("Invoice banao", "en-US"), "hi-IN");
  assert.equal(getAssistantSpeechLanguage("Aapka invoice ready hai", "en-US"), "hi-IN");
});

test("does not misclassify ordinary English as Roman Hindi", () => {
  assert.equal(getAssistantSpeechLanguage("Please show my invoice", "en-US"), "en-IN");
});

test("voice review preserves names, amounts and later segments", async () => {
  const {voiceChoices} = await import("./assistant-speech.mjs");
  const parts = [["Hi Yash","niyam","niyam"],["15000","50000"]].map(row=>row.map(transcript=>({transcript})));
  assert.deepEqual(voiceChoices(parts),["Hi Yash 15000","niyam 15000","Hi Yash 50000"]);
  assert.deepEqual(voiceChoices([[]]),[]);
});
