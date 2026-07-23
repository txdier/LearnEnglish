import { describe, expect, it } from 'vitest';
import { extractAudioRequest } from '../frontend/src/audio';

describe('audio helpers', () => {
  it('extracts text and voice from a TTS audio URL for fallback playback', () => {
    expect(extractAudioRequest('/api/tts/audio/word/computer?voice=en-US-JennyNeural')).toEqual({
      type: 'word',
      text: 'computer',
      voice: 'en-US-JennyNeural',
    });

    expect(extractAudioRequest('/api/tts/audio/sentence/The%20browser%20expects%20CSS.')).toEqual({
      type: 'sentence',
      text: 'The browser expects CSS.',
      voice: undefined,
    });
  });

  it('ignores non-TTS audio URLs', () => {
    expect(extractAudioRequest('/assets/tone.mp3')).toBeNull();
  });
});
