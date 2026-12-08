import {useMemo, useState, type FormEvent} from 'react';
import {Check, Plus, Search, X} from 'lucide-react';
import {motion} from 'motion/react';
import {WORLD_LANGUAGE_CATALOG} from '../data/languages';
import type {LanguageOption} from '../types/language';

interface AddLanguageModalProps {
  isOpen: boolean;
  pinnedLanguages: LanguageOption[];
  onClose: () => void;
  onAddAndSelectLanguage: (language: LanguageOption) => void;
}

export function AddLanguageModal({
  isOpen,
  pinnedLanguages,
  onClose,
  onAddAndSelectLanguage,
}: AddLanguageModalProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [customName, setCustomName] = useState('');
  const [customCode, setCustomCode] = useState('');
  const [customError, setCustomError] = useState('');

  const pinnedCodes = useMemo(
    () => new Set(pinnedLanguages.map((l) => l.code.toLowerCase())),
    [pinnedLanguages],
  );

  const filteredLanguages = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return WORLD_LANGUAGE_CATALOG;
    return WORLD_LANGUAGE_CATALOG.filter(
      (lang) =>
        lang.name.toLowerCase().includes(q) ||
        lang.nativeName.toLowerCase().includes(q) ||
        lang.code.toLowerCase().includes(q),
    );
  }, [searchQuery]);

  if (!isOpen) return null;

  const handleAddCustom = (e: FormEvent) => {
    e.preventDefault();
    const trimmedName = customName.trim();
    if (!trimmedName) {
      setCustomError('Enter a language name to add it.');
      return;
    }

    const derivedTag =
      trimmedName
        .replace(/[^a-zA-Z]/g, '')
        .slice(0, 3)
        .toUpperCase() || 'CUS';

    const rawCode = customCode.trim();
    const resolvedCode = rawCode || `${derivedTag.toLowerCase()}-CUSTOM`;

    const customLang: LanguageOption = {
      code: resolvedCode,
      name: trimmedName,
      nativeName: trimmedName,
      shortTag: derivedTag.slice(0, 3),
      guideLabel: 'Phonetic Guide',
      isDefaultPinned: false,
    };

    setCustomName('');
    setCustomCode('');
    setCustomError('');
    onAddAndSelectLanguage(customLang);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-stone-900/35 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="add-language-title"
    >
      <motion.div
        initial={{opacity: 0, y: 16, scale: 0.98}}
        animate={{opacity: 1, y: 0, scale: 1}}
        transition={{duration: 0.2, ease: [0.16, 1, 0.3, 1]}}
        className="w-full sm:max-w-xl bg-white border border-stone-200 rounded-t-3xl sm:rounded-2xl shadow-2xl shadow-stone-900/15 max-h-[88vh] flex flex-col overflow-hidden"
      >
        <div className="px-5 py-4 border-b border-stone-200/80 flex items-center justify-between gap-4">
          <div>
            <h2 id="add-language-title" className="text-lg font-semibold text-stone-900">
              Add & Pin Language
            </h2>
            <p className="text-xs text-stone-500 mt-0.5">
              Each language keeps its own XP, daily streak, and mistake bank.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="min-h-[40px] min-w-[40px] rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-600 flex items-center justify-center cursor-pointer transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-5 pt-4 pb-3 border-b border-stone-200/60">
          <div className="relative">
            <Search className="w-4 h-4 text-stone-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search 30+ languages (Spanish, Arabic, Urdu, Thai...)"
              className="w-full h-11 pl-10 pr-4 rounded-xl bg-stone-50 border border-stone-200 text-sm text-stone-900 placeholder:text-stone-400 focus:outline-none focus:border-indigo-500 focus:bg-white transition-colors"
              autoFocus
            />
          </div>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-2">
          {filteredLanguages.length === 0 ? (
            <div className="py-6 text-center text-sm text-stone-500">
              No catalog match for "{searchQuery}". Add it as a custom language below.
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {filteredLanguages.map((lang) => {
                const isPinned = pinnedCodes.has(lang.code.toLowerCase());
                return (
                  <motion.button
                    key={lang.code}
                    type="button"
                    whileHover={{y: -1}}
                    whileTap={{scale: 0.98}}
                    onClick={() => {
                      onAddAndSelectLanguage(lang);
                      onClose();
                    }}
                    className={`flex items-center justify-between gap-3 p-3 rounded-xl border text-left transition-colors cursor-pointer min-h-[56px] ${
                      isPinned
                        ? 'bg-indigo-50 border-indigo-200 text-stone-900'
                        : 'bg-stone-50/70 hover:bg-stone-100/80 border-stone-200/80 text-stone-800'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span
                        className={`w-9 h-9 rounded-lg border flex items-center justify-center font-mono text-xs font-semibold shrink-0 ${
                          isPinned
                            ? 'bg-white border-indigo-200 text-indigo-600'
                            : 'bg-white border-stone-200 text-stone-700'
                        }`}
                      >
                        {lang.shortTag}
                      </span>
                      <div className="min-w-0">
                        <div className="text-sm font-medium truncate">{lang.name}</div>
                        <div className="text-xs text-stone-500 truncate">
                          {lang.nativeName} · {lang.code}
                        </div>
                      </div>
                    </div>
                    {isPinned ? (
                      <Check className="w-4 h-4 text-indigo-600 shrink-0" />
                    ) : (
                      <Plus className="w-4 h-4 text-stone-400 shrink-0" />
                    )}
                  </motion.button>
                );
              })}
            </div>
          )}
        </div>

        <form onSubmit={handleAddCustom} className="px-5 py-4 border-t border-stone-200/80 bg-stone-50/90">
          <div className="text-xs font-semibold text-stone-700 mb-2">
            Add a custom language
          </div>
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              value={customName}
              onChange={(e) => {
                setCustomName(e.target.value);
                if (customError) setCustomError('');
              }}
              placeholder="Language name (e.g. Icelandic)"
              className="flex-1 h-10 px-3 rounded-xl bg-white border border-stone-200 text-sm text-stone-900 placeholder:text-stone-400 focus:outline-none focus:border-indigo-500"
            />
            <input
              type="text"
              value={customCode}
              onChange={(e) => setCustomCode(e.target.value)}
              placeholder="Locale (opt. is-IS)"
              className="sm:w-36 h-10 px-3 rounded-xl bg-white border border-stone-200 text-sm font-mono text-stone-900 placeholder:text-stone-400 focus:outline-none focus:border-indigo-500"
            />
            <button
              type="submit"
              className="h-10 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors"
            >
              Pin & Switch
            </button>
          </div>
          {customError && <p className="text-xs text-rose-600 mt-1.5">{customError}</p>}
        </form>
      </motion.div>
    </div>
  );
}
