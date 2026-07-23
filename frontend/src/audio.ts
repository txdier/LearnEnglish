export interface AudioRequest {
  type: string;
  text: string;
  voice?: string;
}

export function extractAudioRequest(src: string): AudioRequest | null {
  try {
    const url = new URL(src, 'http://localhost');
    const parts = url.pathname.split('/').filter(Boolean);
    const apiIndex = parts.findIndex((part, index) => part === 'api' && parts[index + 1] === 'tts');
    if (apiIndex === -1 || parts[apiIndex + 2] !== 'audio') {
      return null;
    }

    const type = parts[apiIndex + 3];
    const encodedText = parts.slice(apiIndex + 4).join('/');
    if (!type || !encodedText) {
      return null;
    }

    return {
      type,
      text: decodeURIComponent(encodedText),
      voice: url.searchParams.get('voice') || undefined,
    };
  } catch {
    return null;
  }
}

function chooseBrowserVoice(voiceName: string | undefined, textType: string): SpeechSynthesisVoice | null {
  if (typeof window === 'undefined' || !window.speechSynthesis) {
    return null;
  }

  const voices = window.speechSynthesis.getVoices();
  const preferredLang = voiceName?.startsWith('zh-') || textType === 'definition_cn' ? 'zh' : 'en';
  return voices.find(voice => voice.name === voiceName)
    || voices.find(voice => voice.lang.toLowerCase().startsWith(preferredLang))
    || null;
}

function speakWithBrowser(request: AudioRequest): boolean {
  if (typeof window === 'undefined' || !window.speechSynthesis || typeof SpeechSynthesisUtterance === 'undefined') {
    return false;
  }

  const utterance = new SpeechSynthesisUtterance(request.type === 'spell'
    ? request.text.split('').join(', ')
    : request.text);
  utterance.lang = request.voice?.startsWith('zh-') || request.type === 'definition_cn' ? 'zh-CN' : 'en-US';
  const voice = chooseBrowserVoice(request.voice, request.type);
  if (voice) {
    utterance.voice = voice;
  }

  window.speechSynthesis.cancel();
  window.speechSynthesis.speak(utterance);
  return true;
}

export async function playAudio(src: string): Promise<void> {
  try {
    const response = await fetch(src);
    if (!response.ok) {
      throw new Error(`Audio request failed: ${response.status}`);
    }

    const blob = await response.blob();
    const objectUrl = URL.createObjectURL(blob);
    const audio = new Audio(objectUrl);
    audio.addEventListener('ended', () => URL.revokeObjectURL(objectUrl), { once: true });
    audio.addEventListener('error', () => URL.revokeObjectURL(objectUrl), { once: true });
    await audio.play();
  } catch (error) {
    const request = extractAudioRequest(src);
    if (request && speakWithBrowser(request)) {
      return;
    }
    console.warn('Audio playback failed', error);
  }
}
