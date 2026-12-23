import test from 'node:test';
import assert from 'node:assert/strict';
import {
  base64ToInt16,
  buildHistorySummaryForVoice,
  computeRmsLevel,
  detectLikelyLanguage,
  downsampleFloat32,
  evaluateTurnAudioOutcome,
  float32ToInt16Pcm,
  formatBytesCompact,
  formatDuration,
  formatTimestampShort,
  getReconnectDelayMs,
  int16ToBase64,
  int16ToFloat32,
  isNonRecoverableVoiceError,
  isVoiceActivityDetected,
} from './audioPcm.ts';

test('downsampleFloat32 reduces 48kHz to 16kHz accurately', () => {
  const input = new Float32Array(480);
  for (let i = 0; i < input.length; i++) input[i] = 0.5;
  const out = downsampleFloat32(input, 48000, 16000);
  assert.equal(out.length, 160);
  assert.ok(Math.abs(out[0] - 0.5) < 0.001);
});

test('float32ToInt16Pcm clamps out-of-range values and round-trips via base64', () => {
  const input = new Float32Array([-2.0, -0.5, 0, 0.5, 2.0]);
  const pcm = float32ToInt16Pcm(input);
  assert.equal(pcm[0], -32768);
  assert.equal(pcm[4], 32767);

  const b64 = int16ToBase64(pcm);
  const decoded = base64ToInt16(b64);
  assert.equal(decoded.length, pcm.length);
  assert.deepEqual(Array.from(decoded), Array.from(pcm));

  const floatOut = int16ToFloat32(decoded);
  assert.ok(Math.abs(floatOut[1] - -0.5) < 0.001);
  assert.ok(Math.abs(floatOut[3] - 0.5) < 0.001);
});

test('computeRmsLevel returns 0 for silence and higher energy for loud speech', () => {
  const silent = new Float32Array(128).fill(0);
  const loud = new Float32Array(128).fill(0.4);
  assert.equal(computeRmsLevel(silent), 0);
  assert.ok(computeRmsLevel(loud) > 0.8);
  assert.ok(computeRmsLevel(loud) <= 1);
});

test('buildHistorySummaryForVoice skips error messages and bounds size', () => {
  const summary = buildHistorySummaryForVoice([
    { role: 'user', content: 'First question' },
    { role: 'assistant', content: 'Broken', error: true },
    { role: 'assistant', content: 'Helpful answer' },
  ]);
  assert.ok(summary.includes('User: First question'));
  assert.ok(summary.includes('NOVA: Helpful answer'));
  assert.ok(!summary.includes('Broken'));
});

test('getReconnectDelayMs applies capped exponential backoff', () => {
  const d0 = getReconnectDelayMs(0);
  const d1 = getReconnectDelayMs(1);
  const d10 = getReconnectDelayMs(10);
  assert.ok(d1 > d0);
  assert.equal(d10, 4000);
});

test('formatDuration formats seconds as MM:SS', () => {
  assert.equal(formatDuration(0), '00:00');
  assert.equal(formatDuration(9), '00:09');
  assert.equal(formatDuration(65), '01:05');
  assert.equal(formatDuration(600), '10:00');
  assert.equal(formatDuration(-5), '00:00');
});

test('detectLikelyLanguage recognizes Indian, East Asian, European, and mixed scripts', () => {
  assert.equal(detectLikelyLanguage('నమస్కారం ఎలా ఉన్నారు'), 'Telugu');
  assert.equal(detectLikelyLanguage('నమస్కారం NOVA'), 'Telugu · English');
  assert.equal(detectLikelyLanguage('idi ela work avutundi?'), 'Telugu · English');
  assert.equal(detectLikelyLanguage('मैं नोवा हूँ'), 'Hindi');
  assert.equal(detectLikelyLanguage('வணக்கம்'), 'Tamil');
  assert.equal(detectLikelyLanguage('ನಮಸ್ಕಾರ'), 'Kannada');
  assert.equal(detectLikelyLanguage('നമസ്കാരം'), 'Malayalam');
  assert.equal(detectLikelyLanguage('নমস্কার'), 'Bengali');
  assert.equal(detectLikelyLanguage('નમસ્તે'), 'Gujarati');
  assert.equal(detectLikelyLanguage('こんにちは'), 'Japanese');
  assert.equal(detectLikelyLanguage('안녕하세요'), 'Korean');
  assert.equal(detectLikelyLanguage('Hola, ¿cómo estás?'), 'Spanish');
  assert.equal(detectLikelyLanguage('Bonjour, merci'), 'French');
  assert.equal(detectLikelyLanguage('Hello, how are you?'), 'English');
  assert.equal(detectLikelyLanguage('   '), null);
});

test('isVoiceActivityDetected distinguishes silence from active speech energy', () => {
  assert.equal(isVoiceActivityDetected(0), false);
  assert.equal(isVoiceActivityDetected(0.02), false);
  assert.equal(isVoiceActivityDetected(NaN), false);
  assert.equal(isVoiceActivityDetected(0.08), true);
  assert.equal(isVoiceActivityDetected(0.5, 0.2), true);
});

test('evaluateTurnAudioOutcome flags text-without-audio turns honestly', () => {
  assert.equal(evaluateTurnAudioOutcome('Hello there', 3, true), 'audio_ok');
  assert.equal(evaluateTurnAudioOutcome('', 1, false), 'audio_ok');
  assert.equal(evaluateTurnAudioOutcome('Hello there', 0, false), 'text_without_audio');
  assert.equal(evaluateTurnAudioOutcome('   ', 0, false), 'empty');
});

test('formatBytesCompact and formatTimestampShort format diagnostic values cleanly', () => {
  assert.equal(formatBytesCompact(0), '0 B');
  assert.equal(formatBytesCompact(512), '512 B');
  assert.equal(formatBytesCompact(2048), '2.0 KB');
  assert.equal(formatBytesCompact(2 * 1024 * 1024), '2.00 MB');
  assert.equal(formatTimestampShort(null), '—');
  assert.match(formatTimestampShort(Date.now()), /\d{2}:\d{2}:\d{2}/);
});

test('isNonRecoverableVoiceError prevents retry loops on auth, quota, and mic denial', () => {
  assert.equal(isNonRecoverableVoiceError('MISSING_API_KEY'), true);
  assert.equal(isNonRecoverableVoiceError('API_KEY_INVALID'), true);
  assert.equal(isNonRecoverableVoiceError('QUOTA_EXHAUSTED'), true);
  assert.equal(isNonRecoverableVoiceError('MIC_DENIED'), true);
  assert.equal(isNonRecoverableVoiceError('NETWORK_ERROR'), false);
  assert.equal(isNonRecoverableVoiceError('CONNECT_TIMEOUT'), false);
});
