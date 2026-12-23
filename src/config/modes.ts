import type { NovaMode, NovaSettings } from '../types/nova';

export interface ModeDefinition {
  id: NovaMode;
  label: string;
  shortLabel: string;
  description: string;
  accentFrom: string;
  accentTo: string;
  promptPlaceholder: string;
  starterPrompts: string[];
}

export const NOVA_MODES: ModeDefinition[] = [
  {
    id: 'general',
    label: 'General',
    shortLabel: 'General',
    description: 'Balanced intelligence for everyday questions, writing, and analysis.',
    accentFrom: '#3B82F6',
    accentTo: '#7C3AED',
    promptPlaceholder: 'Ask NOVA anything…',
    starterPrompts: [
      'Summarize the core principles of great product design',
      'Help me draft a concise, confident executive update email',
      'Compare renewable energy storage technologies in a table',
    ],
  },
  {
    id: 'study',
    label: 'Study Mode',
    shortLabel: 'Study',
    description: 'Explains subjects clearly, solves problems step by step, and prepares exam notes.',
    accentFrom: '#2563EB',
    accentTo: '#06B6D4',
    promptPlaceholder: 'Ask a concept to learn, problem to solve, or exam topic…',
    starterPrompts: [
      'Explain quantum entanglement using a simple everyday analogy',
      'Walk me through Bayes theorem with a solved example',
      'Create a concise revision sheet for cellular respiration',
    ],
  },
  {
    id: 'creative',
    label: 'Creative Mode',
    shortLabel: 'Creative',
    description: 'Generates stories, scripts, product names, and bold original concepts.',
    accentFrom: '#8B5CF6',
    accentTo: '#EC4899',
    promptPlaceholder: 'Describe a story, campaign, script, or concept to create…',
    starterPrompts: [
      'Write the opening scene of a sci-fi short set on an ocean moon',
      'Brainstorm 10 distinctive names for a minimalist audio startup',
      'Draft a 60-second cinematic launch video script for a smart desk lamp',
    ],
  },
  {
    id: 'developer',
    label: 'Developer Mode',
    shortLabel: 'Developer',
    description: 'Writes, reviews, refactors, and debugs production-quality code.',
    accentFrom: '#3B82F6',
    accentTo: '#6366F1',
    promptPlaceholder: 'Paste code to debug or describe what you want to build…',
    starterPrompts: [
      'Write a type-safe exponential backoff helper in TypeScript',
      'Explain the difference between optimistic and pessimistic locking',
      'Design a clean REST API schema for a collaborative task manager',
    ],
  },
  {
    id: 'research',
    label: 'Research Mode',
    shortLabel: 'Research',
    description: 'Organizes complex findings, weighs trade-offs, and synthesizes comparisons.',
    accentFrom: '#0EA5E9',
    accentTo: '#7C3AED',
    promptPlaceholder: 'Enter a topic, hypothesis, or comparison to analyze…',
    starterPrompts: [
      'Compare edge computing vs. centralized cloud for real-time apps',
      'Break down the economics of vertical farming with key trade-offs',
      'Outline a structured research framework for evaluating SaaS pricing',
    ],
  },
  {
    id: 'personal',
    label: 'Personal Mode',
    shortLabel: 'Personal',
    description: 'Helps organize priorities, routines, travel plans, and daily decisions.',
    accentFrom: '#6366F1',
    accentTo: '#A855F7',
    promptPlaceholder: 'Share a goal, schedule, or task list to organize…',
    starterPrompts: [
      'Plan a realistic 5-day deep work schedule for a busy product week',
      'Create a minimalist packing checklist for a 4-day Tokyo trip',
      'Help me break a big quarterly goal into weekly milestones',
    ],
  },
];

export const SPECIAL_MODES = NOVA_MODES.filter((m) => m.id !== 'general');

export interface QuickActionCard {
  id: string;
  title: string;
  subtitle: string;
  mode: NovaMode;
  prompt: string;
  icon: 'compass' | 'pen' | 'lightbulb' | 'book' | 'code' | 'search';
}

export const QUICK_ACTIONS: QuickActionCard[] = [
  {
    id: 'ask',
    title: 'Ask Anything',
    subtitle: 'Get crisp, clear answers on any topic',
    mode: 'general',
    prompt: 'What are five mental models that dramatically improve everyday decision-making?',
    icon: 'compass',
  },
  {
    id: 'write',
    title: 'Write Anything',
    subtitle: 'Emails, essays, scripts, and documents',
    mode: 'personal',
    prompt: 'Help me write a thoughtful, concise email following up after an inspiring product meeting.',
    icon: 'pen',
  },
  {
    id: 'ideas',
    title: 'Generate Ideas',
    subtitle: 'Original concepts and creative sparks',
    mode: 'creative',
    prompt: 'Brainstorm 6 innovative mobile app ideas that blend ambient computing with daily calm.',
    icon: 'lightbulb',
  },
  {
    id: 'explain',
    title: 'Explain Concepts',
    subtitle: 'Complex ideas made intuitive and simple',
    mode: 'study',
    prompt: 'Explain how transformers and attention mechanisms work in plain, intuitive language.',
    icon: 'book',
  },
  {
    id: 'code',
    title: 'Code Assistant',
    subtitle: 'Write, review, and debug with precision',
    mode: 'developer',
    prompt: 'Write a clean React custom hook for debounced search with proper cleanup and TypeScript types.',
    icon: 'code',
  },
  {
    id: 'research',
    title: 'Research Assistant',
    subtitle: 'Synthesize insights and compare trade-offs',
    mode: 'research',
    prompt: 'Give me a structured comparison of SQL vs. NoSQL databases across consistency, scaling, and cost.',
    icon: 'search',
  },
];

export const LIVE_VOICE_PRESETS = [
  { id: 'Zephyr', name: 'Zephyr', tone: 'Warm, clear & natural' },
  { id: 'Kore', name: 'Kore', tone: 'Confident & composed' },
  { id: 'Aoede', name: 'Aoede', tone: 'Bright & conversational' },
  { id: 'Puck', name: 'Puck', tone: 'Upbeat & friendly' },
  { id: 'Charon', name: 'Charon', tone: 'Calm, deep & grounded' },
  { id: 'Fenrir', name: 'Fenrir', tone: 'Rich & expressive' },
  { id: 'Leda', name: 'Leda', tone: 'Soft, articulate & gentle' },
  { id: 'Orus', name: 'Orus', tone: 'Crisp & authoritative' },
] as const;

export const DEFAULT_SETTINGS: NovaSettings = {
  theme: 'dark',
  responseStyle: 'balanced',
  thinkingLevel: 'medium',
  customInstructions: '',
  preferredProvider: 'auto',
  liveVoiceName: 'Zephyr',
  autoDetectLanguage: true,
  preferredLanguage: 'en',
  multilingualMode: true,
  speakingPace: 'natural',
  pauseToleranceMs: 1200,
  playbackVolume: 1,
  selectedMicId: '',
  saveVoiceHistory: true,
  enterToSend: true,
};

export function getModeDefinition(mode: NovaMode): ModeDefinition {
  return NOVA_MODES.find((m) => m.id === mode) ?? NOVA_MODES[0];
}
