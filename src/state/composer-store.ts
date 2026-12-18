import { create } from "zustand";
import { defaultSettings, type ComposerSettings, type Genre } from "../domain/composer";

interface ComposerState {
  settings: ComposerSettings;
  update: (change: Partial<Omit<ComposerSettings, "genres">>) => void;
  toggleGenre: (genre: Genre) => void;
  reset: () => void;
}

// Empty genre selection is an editable draft; validation happens before playback.
export const useComposerStore = create<ComposerState>()((set) => ({
  settings: { ...defaultSettings, genres: [...defaultSettings.genres] },
  update: (change) => set((state) => ({ settings: { ...state.settings, ...change } })),
  toggleGenre: (genre) => set((state) => ({
    settings: {
      ...state.settings,
      genres: state.settings.genres.includes(genre)
        ? state.settings.genres.filter((selected) => selected !== genre)
        : [...state.settings.genres, genre],
    },
  })),
  reset: () => set({ settings: { ...defaultSettings, genres: [...defaultSettings.genres] } }),
}));
