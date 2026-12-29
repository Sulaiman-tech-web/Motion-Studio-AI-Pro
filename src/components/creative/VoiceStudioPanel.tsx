import React, { useState } from 'react';
import {
  Mic,
  Sparkles,
  BookOpen,
  Globe,
  Plus,
  Coins
} from 'lucide-react';
import { ProjectState, EditorState, EditorAction, GeneratedAsset } from '../../types';
import { GenerativeMediaProvider } from '../../services/generativeMediaProvider';
import { createAssetLayer } from '../../utils/importMedia';
import { MediaAudio } from '../MediaView';

type Language = 'en' | 'id' | 'es';

const VOICES: Record<Language, { id: string; label: string }[]> = {
  en: ['Ethan', 'Grant', 'Jasper', 'Harper', 'Iris', 'Olivia', 'Sage'].map((n) => ({ id: `en-US-${n}`, label: n })),
  id: ['Grant', 'Harper'].map((n) => ({ id: `id-ID-${n}`, label: n })),
  es: [
    { id: 'es-MX-Alejo', label: 'Alejo (Mexico)' },
    { id: 'es-MX-Valeria', label: 'Valeria (Mexico)' },
    { id: 'es-ES-Marta', label: 'Marta (Spain)' }
  ]
};

// Swaps whole words for their phonetic spelling before synthesis
const applyPronunciation = (script: string, dictionary: Record<string, string>) =>
  script
    .split(/([\p{L}\p{N}]+)/u)
    .map((word) => (Object.hasOwn(dictionary, word) ? dictionary[word] : word))
    .join('');

interface VoiceStudioPanelProps {
  project: ProjectState;
  editor: EditorState;
  dispatch: React.Dispatch<EditorAction>;
}

export const VoiceStudioPanel: React.FC<VoiceStudioPanelProps> = ({
  project,
  editor,
  dispatch
}) => {
  const [script, setScript] = useState(
    'Silence is not the absence of sound. It is the beginning of total creative clarity. Experience Aura Pro today.'
  );
  const [language, setLanguage] = useState<Language>('en');
  const [voice, setVoice] = useState(VOICES.en[0].id);
  const [isGenerating, setIsGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [voiceAsset, setVoiceAsset] = useState<GeneratedAsset | null>(null);
  const [dictKey, setDictKey] = useState('');
  const [dictValue, setDictValue] = useState('');

  const provider = GenerativeMediaProvider.getInstance();

  const handleGenerateVoice = async () => {
    setIsGenerating(true);
    setError(null);
    try {
      const asset = await provider.generateVoice({ script: applyPronunciation(script, pronunciationDict), voice });
      dispatch({ type: 'DEDUCT_CREDITS', payload: 10 });
      dispatch({ type: 'ADD_GENERATED_ASSET', payload: asset });
      setVoiceAsset(asset);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setIsGenerating(false);
    }
  };

  const handleAddPronunciation = () => {
    if (!dictKey.trim() || !dictValue.trim()) return;
    const existing = project.brandKit?.pronunciationDictionary || {};
    dispatch({
      type: 'SET_BRAND_KIT',
      payload: {
        pronunciationDictionary: {
          ...existing,
          [dictKey.trim()]: dictValue.trim()
        }
      }
    });
    setDictKey('');
    setDictValue('');
  };

  const pronunciationDict = project.brandKit?.pronunciationDictionary || {
    Aura: 'AW-rah',
    ANC: 'A-N-C'
  };

  return (
    <div className="flex flex-col h-full overflow-y-auto p-4 space-y-4 text-neutral-200">
      {/* Header */}
      <div className="bg-neutral-900 border border-neutral-800 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Mic size={16} className="text-emerald-400" />
            <h2 className="text-xs font-bold text-white uppercase tracking-wider">
              AI Voiceover Studio Pro
            </h2>
          </div>
          <p className="text-[11px] text-neutral-400 mt-0.5">
            Neural voiceover in English, Indonesian and Spanish, with a pronunciation dictionary.
          </p>
        </div>

        <div className="flex items-center gap-2 bg-neutral-950 border border-neutral-800 px-3 py-1.5 rounded-lg text-xs">
          <Coins size={14} className="text-amber-400" />
          <span className="text-neutral-400">10 Credits / Generation</span>
        </div>
      </div>

      {/* Script & Voice Setup Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Left 2 Cols: Script input & Player */}
        <div className="lg:col-span-2 space-y-3">
          <div className="bg-neutral-900/80 border border-neutral-800 rounded-xl p-4 space-y-3">
            <div className="flex items-center justify-between">
              <label className="text-[10px] uppercase font-bold text-neutral-500">
                Spoken Voiceover Script
              </label>
              <div className="flex items-center gap-1 text-[10px] text-neutral-400">
                <Globe size={11} className="text-blue-400" />
                <select
                  value={language}
                  onChange={(e) => {
                    const next = e.target.value as Language;
                    setLanguage(next);
                    setVoice(VOICES[next][0].id);
                  }}
                  className="bg-neutral-950 text-white rounded px-2 py-0.5 text-[11px] outline-none border border-neutral-800"
                >
                  <option value="en">English (US Master)</option>
                  <option value="id">Indonesian (Bahasa Natural)</option>
                  <option value="es">Spanish</option>
                </select>
              </div>
            </div>

            <textarea
              rows={3}
              maxLength={1800}
              value={script}
              onChange={(e) => setScript(e.target.value)}
              className="w-full bg-neutral-950 border border-neutral-800 rounded-lg p-3 text-xs text-white outline-none focus:border-emerald-500 resize-none"
            />

            {error && (
              <p role="alert" className="text-[11px] text-rose-300 bg-rose-950/60 border border-rose-900 rounded-lg p-2">
                {error}
              </p>
            )}
            {voiceAsset && <MediaAudio mediaUrl={voiceAsset.assetUrl} />}

            {/* Controls */}
            <div className="flex items-center justify-between pt-1">
              <button
                onClick={() =>
                  dispatch({ type: 'ADD_LAYER', payload: createAssetLayer(voiceAsset!, project, editor.currentTime) })
                }
                disabled={!voiceAsset}
                className="text-xs bg-neutral-800 hover:bg-neutral-700 text-neutral-200 px-3 py-1.5 rounded-lg transition flex items-center gap-1.5 border border-neutral-700 disabled:opacity-40"
              >
                <Plus size={13} />
                <span>Add to Timeline</span>
              </button>

              <button
                onClick={handleGenerateVoice}
                disabled={isGenerating}
                className="bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs px-4 py-2 rounded-lg transition flex items-center gap-1.5 shadow-lg shadow-emerald-900/30 disabled:opacity-50"
              >
                <Sparkles size={14} />
                <span>{isGenerating ? 'Synthesizing...' : 'Generate Voiceover (10 Cr)'}</span>
              </button>
            </div>
          </div>
        </div>

        {/* Right Col: Voice & Pronunciation Dictionary */}
        <div className="space-y-4">
          <div className="bg-neutral-900/80 border border-neutral-800 rounded-xl p-4 space-y-3 text-xs">
            <h3 className="text-[10px] font-bold uppercase text-neutral-400 tracking-wider">
              Voice
            </h3>

            <div>
              <label className="text-[10px] text-neutral-500 block mb-1">Speaker Model</label>
              <select
                value={voice}
                onChange={(e) => setVoice(e.target.value)}
                className="w-full bg-neutral-950 border border-neutral-800 rounded px-2.5 py-1.5 text-white outline-none"
              >
                {VOICES[language].map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Pronunciation Dictionary */}
          <div className="bg-neutral-900/80 border border-neutral-800 rounded-xl p-4 space-y-2.5 text-xs">
            <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase text-neutral-400">
              <BookOpen size={13} className="text-blue-400" />
              <span>Pronunciation Dictionary</span>
            </div>

            <div className="flex gap-1.5">
              <input
                type="text"
                placeholder="Word (e.g. Aura)"
                value={dictKey}
                onChange={(e) => setDictKey(e.target.value)}
                className="flex-1 bg-neutral-950 border border-neutral-800 rounded px-2 py-1 text-white text-[11px] outline-none"
              />
              <input
                type="text"
                placeholder="Phonetic (AW-rah)"
                value={dictValue}
                onChange={(e) => setDictValue(e.target.value)}
                className="flex-1 bg-neutral-950 border border-neutral-800 rounded px-2 py-1 text-white text-[11px] outline-none"
              />
              <button
                onClick={handleAddPronunciation}
                className="bg-blue-600 hover:bg-blue-500 text-white p-1.5 rounded transition"
              >
                <Plus size={13} />
              </button>
            </div>

            <div className="space-y-1 max-h-24 overflow-y-auto">
              {Object.entries(pronunciationDict).map(([k, v]) => (
                <div
                  key={k}
                  className="flex items-center justify-between bg-neutral-950 px-2 py-1 rounded text-[10px] font-mono text-neutral-300"
                >
                  <span className="text-white font-bold">{k}</span>
                  <span className="text-emerald-400">→ {v}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
