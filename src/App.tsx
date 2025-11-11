import type { ChangeEvent, Dispatch, FormEvent, MouseEvent, ReactNode, WheelEvent } from 'react';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState
} from 'react';
import { jsPDF } from 'jspdf';
import html2canvas from 'html2canvas';
import type {
  ConnectionStyle,
  LifeEvent,
  NodeShape,
  PartnerLink,
  Person,
  ToastMessage,
  TreeSettings
} from './types';
import {
  ZOOM_MAX,
  ZOOM_MIN,
  ZOOM_STEP,
  calculateAge,
  collectPersonEvents,
  deepClone,
  formatDate,
  generateId
} from './utils';

type ToastContextValue = {
  showToast: (message: string, type?: ToastMessage['type'], duration?: number) => void;
};

const ToastContext = createContext<ToastContextValue | undefined>(undefined);

const ToastProvider = ({ children }: { children: ReactNode }) => {
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const timersRef = useRef<Record<number, number>>({});

  const showToast = useCallback(
    (message: string, type: ToastMessage['type'] = 'info', duration = 3500) => {
      const id = Date.now() + Math.random();
      setToasts((prev) => [...prev, { id, message, type }]);
      const timer = window.setTimeout(() => {
        setToasts((prev) => prev.filter((toast) => toast.id !== id));
      }, duration);
      timersRef.current[id] = timer;
    },
    []
  );

  useEffect(
    () => () => {
      Object.values(timersRef.current).forEach((timer) => window.clearTimeout(timer));
    },
    []
  );

  return (
    <ToastContext.Provider value={{ showToast }}>
      {children}
      <div className="fixed top-4 right-4 z-[200] space-y-2">
        {toasts.map((toast) => (
          <div
            key={toast.id}
            className={`rounded-xl px-4 py-3 shadow-lg text-sm font-medium text-white transition-all ${
              toast.type === 'success'
                ? 'bg-emerald-500'
                : toast.type === 'error'
                ? 'bg-rose-500'
                : toast.type === 'warning'
                ? 'bg-amber-500'
                : 'bg-indigo-500'
            }`}
          >
            {toast.message}
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
};

const useToast = () => {
  const context = useContext(ToastContext);
  if (!context) {
    throw new Error('useToast must be used within a ToastProvider');
  }
  return context;
};

const defaultTreeSettings: TreeSettings = {
  showPhotos: true,
  showBirthDates: true,
  showDeathDates: true,
  showAge: true,
  showRelationshipLabels: true,
  showNicknames: true,
  showOccupation: true,
  showContact: false,
  compactCards: false,
  enableDepthShadows: true,
  enableHoverGlow: true,
  enableAnimations: true,
  autoCenterSelected: true,
  showMiniMap: true,
  showGridBackdrop: false,
  nodeShape: 'rounded',
  connectionStyle: 'curved',
  treeLayout: 'hierarchical',
  boxWidth: 220,
  boxHeight: 120,
  fontSize: 14,
  nodeSpacing: 80,
  levelSpacing: 140,
  maleColor: '#dbeafe',
  femaleColor: '#fce7f3',
  otherColor: '#e9d5ff',
  backgroundColor: '#ffffff',
  textColor: '#1f2937',
  connectionColor: '#64748b',
  highlightColor: '#6366f1',
  accentColor: '#4f46e5'
};

const createEmptyPerson = (): Person => ({
  id: generateId('person'),
  givenNames: '',
  middleNames: '',
  surname: '',
  surnameAtBirth: '',
  nickname: '',
  title: '',
  suffix: '',
  gender: 'other',
  birthDate: '',
  birthPlace: '',
  deathDate: '',
  deathPlace: '',
  causeOfDeath: '',
  burialDate: '',
  burialPlace: '',
  photo: '',
  email: '',
  phone: '',
  address: '',
  profession: '',
  company: '',
  education: '',
  interests: '',
  biography: '',
  notes: '',
  privateInfo: false,
  parents: [],
  partners: [],
  children: [],
  siblings: [],
  tags: [],
  events: []
});

const cn = (...classes: (string | false | null | undefined)[]) =>
  classes.filter(Boolean).join(' ');

const formatPersonLabel = (person: Person) =>
  [person.givenNames, person.middleNames, person.surname].filter(Boolean).join(' ');

const normalizeRelationships = (people: Person[]): Person[] => {
  const map = new Map<string, Person>();
  const normalized = deepClone(people);

  normalized.forEach((person) => {
    map.set(person.id, person);
    person.parents = Array.from(new Set(person.parents.filter((id) => id && id !== person.id)));
    person.children = Array.from(new Set(person.children.filter((id) => id && id !== person.id)));
    person.siblings = Array.from(new Set(person.siblings.filter((id) => id && id !== person.id)));
    person.partners = person.partners
      .filter((partner) => partner.personId && partner.personId !== person.id)
      .map((partner) => ({
        ...partner,
        type: partner.type ?? 'relationship'
      }));
  });

  normalized.forEach((person) => {
    person.parents.forEach((parentId) => {
      const parent = map.get(parentId);
      if (parent && !parent.children.includes(person.id)) {
        parent.children.push(person.id);
      }
    });

    person.children.forEach((childId) => {
      const child = map.get(childId);
      if (child && !child.parents.includes(person.id)) {
        child.parents.push(person.id);
      }
    });

    person.siblings.forEach((siblingId) => {
      const sibling = map.get(siblingId);
      if (sibling && !sibling.siblings.includes(person.id)) {
        sibling.siblings.push(person.id);
      }
    });

    person.partners.forEach((partnerLink) => {
      const partner = map.get(partnerLink.personId);
      if (!partner) return;
      const partnerHasReciprocal = partner.partners.some(
        (link) => link.personId === person.id
      );
      if (!partnerHasReciprocal) {
        partner.partners.push({
          personId: person.id,
          type: partnerLink.type,
          marriageDate: partnerLink.marriageDate,
          divorceDate: partnerLink.divorceDate,
          notes: partnerLink.notes
        });
      }
    });
  });

  return normalized.map((person) => ({
    ...person,
    parents: Array.from(new Set(person.parents)),
    children: Array.from(new Set(person.children)),
    siblings: Array.from(new Set(person.siblings)),
    partners: person.partners.filter(
      (partner, index, self) =>
        self.findIndex((item) => item.personId === partner.personId) === index
    )
  }));
};

type Coordinate = { x: number; y: number };

type StatisticsSummary = {
  total: number;
  living: number;
  genderCounts: { male: number; female: number; other: number };
  averageAge: number | null;
  oldest: Person | null;
  professions: Array<[string, number]>;
  surnames: string[];
};

const computeTreePositions = (
  people: Person[],
  settings: TreeSettings,
  viewportWidth: number
) => {
  const map = new Map<string, Coordinate>();
  if (!people.length) {
    return map;
  }

  const width = Math.max(viewportWidth, 960);
  const spacingX = settings.boxWidth + settings.nodeSpacing;
  const spacingY = settings.boxHeight + settings.levelSpacing;

  const byId = new Map<string, Person>();
  people.forEach((person) => byId.set(person.id, person));

  const roots = people.filter((person) => (person.parents?.length ?? 0) === 0);
  const queue: Array<{ person: Person; depth: number }> = [];
  const visited = new Set<string>();
  const levels: Person[][] = [];

  const enqueue = (person: Person, depth: number) => {
    queue.push({ person, depth });
  };

  const seeds = roots.length ? roots : people;
  seeds.forEach((seed) => enqueue(seed, 0));

  while (queue.length) {
    const { person, depth } = queue.shift()!;
    if (visited.has(person.id)) continue;
    visited.add(person.id);

    if (!levels[depth]) levels[depth] = [];
    levels[depth].push(person);

    (person.children ?? []).forEach((childId) => {
      const child = byId.get(childId);
      if (child && !visited.has(child.id)) {
        enqueue(child, depth + 1);
      }
    });

    (person.partners ?? []).forEach((partnerLink) => {
      const partner = byId.get(partnerLink.personId);
      if (partner && !visited.has(partner.id)) {
        enqueue(partner, depth);
      }
    });
  }

  people.forEach((person) => {
    if (!visited.has(person.id)) {
      const depth = levels.length;
      if (!levels[depth]) levels[depth] = [];
      levels[depth].push(person);
    }
  });

  if (settings.treeLayout === 'radial') {
    const radiusStep = Math.max(settings.boxWidth, settings.boxHeight) + settings.levelSpacing;
    const centerX = width / 2;
    const centerY = width / 2;
    levels.forEach((level, depth) => {
      const radius = radiusStep * (depth + 1);
      const angleStep = level.length > 0 ? (Math.PI * 2) / level.length : Math.PI * 2;
      level.forEach((person, index) => {
        const angle = index * angleStep;
        const x = centerX + Math.cos(angle) * radius - settings.boxWidth / 2;
        const y = centerY + Math.sin(angle) * radius - settings.boxHeight / 2;
        map.set(person.id, { x, y });
      });
    });
    return map;
  }

  if (settings.treeLayout === 'grid') {
    const columns = Math.max(1, Math.ceil(Math.sqrt(people.length)));
    people.forEach((person, index) => {
      const row = Math.floor(index / columns);
      const col = index % columns;
      const x = col * spacingX + settings.nodeSpacing;
      const y = row * spacingY + settings.levelSpacing;
      map.set(person.id, { x, y });
    });
    return map;
  }

  let y = settings.levelSpacing;
  levels.forEach((level) => {
    const levelWidth = Math.max(spacingX * level.length, settings.boxWidth);
    let x = (width - levelWidth) / 2;
    level.forEach((person) => {
      map.set(person.id, { x, y });
      x += spacingX;
    });
    y += spacingY;
  });

  return map;
};

const MainApp = () => {
  const { showToast } = useToast();
  const [people, setPeople] = useState<Person[]>([]);
  const [selectedPerson, setSelectedPerson] = useState<Person | null>(null);
  const [editingPerson, setEditingPerson] = useState<Person | null>(null);
  const [view, setView] = useState<'tree' | 'timeline' | 'calendar' | 'stats' | 'search'>('tree');
  const [darkMode, setDarkMode] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [showAddForm, setShowAddForm] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [zoomLevel, setZoomLevel] = useState(1);
  const [panOffset, setPanOffset] = useState({ x: 0, y: 0 });
  const [treeSettings, setTreeSettings] = useState<TreeSettings>(defaultTreeSettings);
  const [hoveredPerson, setHoveredPerson] = useState<Person | null>(null);

  const historyRef = useRef<Person[][]>([]);
  const redoRef = useRef<Person[][]>([]);
  const treeCanvasRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const saved = window.localStorage.getItem('family-tree-data');
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed.people)) {
          setPeople(parsed.people);
        }
        if (parsed.settings) {
          setTreeSettings({ ...defaultTreeSettings, ...parsed.settings });
        }
        if (typeof parsed.darkMode === 'boolean') {
          setDarkMode(parsed.darkMode);
        }
      } catch (error) {
        console.error('Failed to parse saved data', error);
      }
    }
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    window.localStorage.setItem(
      'family-tree-data',
      JSON.stringify({ people, settings: treeSettings, darkMode })
    );
  }, [people, treeSettings, darkMode]);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    document.documentElement.classList.toggle('dark', darkMode);
  }, [darkMode]);

  const updatePeople = useCallback(
    (updater: (prev: Person[]) => Person[]) => {
      setPeople((prev) => {
        historyRef.current.push(deepClone(prev));
        if (historyRef.current.length > 80) {
          historyRef.current.shift();
        }
        const next = updater(prev);
        redoRef.current = [];
        return next;
      });
    },
    []
  );

  const undo = useCallback(() => {
    if (!historyRef.current.length) {
      showToast('Nothing to undo', 'warning');
      return;
    }
    setPeople((prev) => {
      redoRef.current.push(deepClone(prev));
      const historyState = historyRef.current.pop();
      return historyState ? deepClone(historyState) : prev;
    });
  }, [showToast]);

  const redo = useCallback(() => {
    if (!redoRef.current.length) {
      showToast('Nothing to redo', 'warning');
      return;
    }
    setPeople((prev) => {
      const next = redoRef.current.pop();
      if (next) {
        historyRef.current.push(deepClone(prev));
        return deepClone(next);
      }
      return prev;
    });
  }, [showToast]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && !event.shiftKey && event.key.toLowerCase() === 'z') {
        event.preventDefault();
        undo();
      }
      if (
        (event.ctrlKey || event.metaKey) &&
        (event.key.toLowerCase() === 'y' || (event.shiftKey && event.key.toLowerCase() === 'z'))
      ) {
        event.preventDefault();
        redo();
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'n') {
        event.preventDefault();
        setEditingPerson(createEmptyPerson());
        setShowAddForm(true);
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'f') {
        event.preventDefault();
        document.getElementById('global-search')?.focus();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [redo, undo]);

  const filteredPeople = useMemo(() => {
    if (!searchTerm) return people;
    const needle = searchTerm.toLowerCase();
    return people.filter((person) => {
      const haystack = [
        person.givenNames,
        person.middleNames,
        person.surname,
        person.nickname,
        person.profession,
        person.company,
        person.address,
        person.birthPlace,
        person.deathPlace
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return haystack.includes(needle);
    });
  }, [people, searchTerm]);

  const statistics = useMemo<StatisticsSummary>(() => {
    const genderCounts = people.reduce(
      (acc, person) => {
        const key = person.gender?.toLowerCase() as 'male' | 'female' | 'other';
        if (key === 'male' || key === 'female') {
          acc[key] += 1;
        } else {
          acc.other += 1;
        }
        return acc;
      },
      { male: 0, female: 0, other: 0 }
    );

    const living = people.filter((person) => !person.deathDate).length;
    const ages = people
      .map((person) => calculateAge(person.birthDate, person.deathDate))
      .filter((age): age is number => age !== null);

    const averageAge = ages.length
      ? Math.round(ages.reduce((sum, age) => sum + age, 0) / ages.length)
      : null;

    const oldest = [...people]
      .filter((person) => person.birthDate)
      .sort((a, b) => new Date(a.birthDate ?? 0).getTime() - new Date(b.birthDate ?? 0).getTime())
      .slice(0, 1);

    const professions = [...people.reduce((map, person) => {
      if (!person.profession) return map;
      const key = person.profession.trim();
      if (!key) return map;
      map.set(key, (map.get(key) ?? 0) + 1);
      return map;
    }, new Map<string, number>())]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5);

    const surnames = new Set(people.map((person) => person.surname).filter(Boolean));

    return {
      total: people.length,
      living,
      genderCounts,
      averageAge,
      oldest: oldest[0] ?? null,
      professions,
      surnames: Array.from(surnames)
    };
  }, [people]);

  const timelineEvents = useMemo(() => collectPersonEvents(people), [people]);

  const handleSavePerson = useCallback(
    (draft: Person) => {
      updatePeople((prev) => {
        const next = [...prev];
        const index = next.findIndex((person) => person.id === draft.id);
        if (index >= 0) {
          next[index] = { ...draft };
        } else {
          next.push({ ...draft });
        }
        return normalizeRelationships(next);
      });
      setSelectedPerson(draft);
      setShowAddForm(false);
      setEditingPerson(null);
      showToast('Person saved successfully', 'success');
    },
    [showToast, updatePeople]
  );

  const handleDeletePerson = useCallback(
    (personId: string) => {
      updatePeople((prev) => {
        const remaining = prev.filter((person) => person.id !== personId);
        remaining.forEach((person) => {
          person.parents = person.parents.filter((id) => id !== personId);
          person.children = person.children.filter((id) => id !== personId);
          person.siblings = person.siblings.filter((id) => id !== personId);
          person.partners = person.partners.filter((partner) => partner.personId !== personId);
        });
        return remaining;
      });
      if (selectedPerson?.id === personId) {
        setSelectedPerson(null);
      }
      showToast('Person removed', 'warning');
    },
    [selectedPerson, showToast, updatePeople]
  );

  const handleExportData = useCallback(() => {
    const payload = JSON.stringify(
      {
        version: 1,
        exportedAt: new Date().toISOString(),
        people,
        settings: treeSettings,
        darkMode
      },
      null,
      2
    );
    const blob = new Blob([payload], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `family-tree-${new Date().toISOString().split('T')[0]}.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    showToast('Exported family tree data', 'success');
  }, [darkMode, people, showToast, treeSettings]);

  const handleImportData = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      const file = event.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = (loadEvent) => {
        try {
          const text = loadEvent.target?.result;
          if (typeof text !== 'string') throw new Error('Invalid file contents');
          const parsed = JSON.parse(text);
          if (Array.isArray(parsed.people)) {
            setPeople(normalizeRelationships(parsed.people));
          }
          if (parsed.settings) {
            setTreeSettings({ ...defaultTreeSettings, ...parsed.settings });
          }
          if (typeof parsed.darkMode === 'boolean') {
            setDarkMode(parsed.darkMode);
          }
          showToast('Imported family tree data', 'success');
        } catch (error) {
          console.error(error);
          showToast('Unable to import data. Please verify the file.', 'error');
        }
      };
      reader.readAsText(file);
      event.target.value = '';
    },
    [showToast]
  );

  const handleDownloadImage = useCallback(async () => {
    if (!treeCanvasRef.current) {
      showToast('Tree view not ready yet', 'warning');
      return;
    }
    try {
      const canvas = await html2canvas(treeCanvasRef.current, {
        scale: 2,
        logging: false,
        useCORS: true,
        backgroundColor: treeSettings.backgroundColor
      });
      const link = document.createElement('a');
      link.href = canvas.toDataURL('image/png');
      link.download = `family-tree-${new Date().toISOString().split('T')[0]}.png`;
      link.click();
      showToast('Tree exported as image', 'success');
    } catch (error) {
      console.error(error);
      showToast('Unable to export image', 'error');
    }
  }, [showToast, treeSettings.backgroundColor]);

  const handleDownloadPdf = useCallback(async () => {
    if (!treeCanvasRef.current) {
      showToast('Tree view not ready yet', 'warning');
      return;
    }
    try {
      const canvas = await html2canvas(treeCanvasRef.current, {
        scale: 2,
        logging: false,
        useCORS: true,
        backgroundColor: treeSettings.backgroundColor
      });
      const imageData = canvas.toDataURL('image/png');
      const pdf = new jsPDF({
        orientation: 'landscape',
        unit: 'px',
        format: [canvas.width, canvas.height]
      });
      pdf.addImage(imageData, 'PNG', 0, 0, canvas.width, canvas.height);
      pdf.save(`family-tree-${new Date().toISOString().split('T')[0]}.pdf`);
      showToast('Tree exported as PDF', 'success');
    } catch (error) {
      console.error(error);
      showToast('Unable to export PDF', 'error');
    }
  }, [showToast, treeSettings.backgroundColor]);

  const handleResetView = useCallback(() => {
    setZoomLevel(1);
    setPanOffset({ x: 0, y: 0 });
  }, []);

  const renderCurrentView = () => {
    switch (view) {
      case 'timeline':
        return (
          <TimelineView
            darkMode={darkMode}
            events={timelineEvents}
            people={people}
            onSelectPerson={(personId) => {
              const person = people.find((item) => item.id === personId) ?? null;
              setSelectedPerson(person);
              if (person && view !== 'tree') {
                setView('tree');
              }
            }}
          />
        );
      case 'calendar':
        return (
          <CalendarView
            darkMode={darkMode}
            people={people}
            onSelectPerson={(personId) => {
              const person = people.find((item) => item.id === personId) ?? null;
              setSelectedPerson(person);
              setView('tree');
            }}
          />
        );
      case 'stats':
        return <StatsView darkMode={darkMode} statistics={statistics} />;
      case 'search':
        return (
          <SearchView
            darkMode={darkMode}
            people={filteredPeople}
            query={searchTerm}
            onSelectPerson={(person) => {
              setSelectedPerson(person);
              setView('tree');
            }}
          />
        );
      case 'tree':
      default:
        return (
          <TreeView
            darkMode={darkMode}
            people={people}
            selectedPerson={selectedPerson}
            hoveredPerson={hoveredPerson}
            setSelectedPerson={setSelectedPerson}
            setHoveredPerson={setHoveredPerson}
            treeSettings={treeSettings}
            zoomLevel={zoomLevel}
            setZoomLevel={setZoomLevel}
            panOffset={panOffset}
            setPanOffset={setPanOffset}
            onEditPerson={(person) => {
              setEditingPerson(person);
              setShowAddForm(true);
            }}
            treeCanvasRef={treeCanvasRef}
          />
        );
    }
  };

  return (
    <div className={cn('min-h-screen transition-colors', darkMode ? 'bg-slate-950 text-slate-100' : 'bg-slate-100 text-slate-900')}>
      <div className="flex h-screen overflow-hidden">
        <aside className={cn(
          'hidden w-72 flex-col border-r border-slate-200/60 bg-white/80 px-5 py-6 backdrop-blur-lg dark:border-slate-800/80 dark:bg-slate-900/60 lg:flex',
          darkMode && 'text-slate-200'
        )}>
          <div className="mb-8 space-y-1">
            <h1 className="text-2xl font-semibold tracking-tight">
              Family Tree Studio
            </h1>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Craft, explore, and share your family history.
            </p>
          </div>

          <nav className="space-y-2">
            {[
              { id: 'tree', label: 'Interactive Tree', icon: '🌳' },
              { id: 'timeline', label: 'Timeline', icon: '🕰️' },
              { id: 'calendar', label: 'Calendar', icon: '📅' },
              { id: 'stats', label: 'Insights', icon: '📊' },
              { id: 'search', label: 'Search', icon: '🔍' }
            ].map((item) => (
              <button
                key={item.id}
                onClick={() => setView(item.id as typeof view)}
                className={cn(
                  'flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left text-sm font-medium transition-colors',
                  view === item.id
                    ? 'bg-indigo-500/10 text-indigo-500'
                    : 'hover:bg-slate-100/70 dark:hover:bg-slate-800/60'
                )}
              >
                <span className="text-lg">{item.icon}</span>
                <span>{item.label}</span>
              </button>
            ))}
          </nav>

          <div className="mt-10 space-y-4">
            <button
              onClick={() => {
                setEditingPerson(createEmptyPerson());
                setShowAddForm(true);
              }}
              className="w-full rounded-xl bg-gradient-to-br from-indigo-500 via-indigo-600 to-purple-600 px-4 py-3 text-sm font-semibold text-white shadow-lg shadow-indigo-500/20 transition hover:shadow-indigo-500/30"
            >
              + Add family member
            </button>

            <div className="rounded-xl border border-dashed border-slate-300/60 p-4 text-xs leading-relaxed text-slate-500 dark:border-slate-700 dark:text-slate-400">
              Manage your growing tree with keyboard shortcuts:
              <ul className="mt-2 space-y-1">
                <li className="font-medium text-slate-600 dark:text-slate-300">⌘/Ctrl + Z · Undo</li>
                <li className="font-medium text-slate-600 dark:text-slate-300">⌘/Ctrl + Y · Redo</li>
                <li className="font-medium text-slate-600 dark:text-slate-300">⌘/Ctrl + F · Focus search</li>
                <li className="font-medium text-slate-600 dark:text-slate-300">⌘/Ctrl + N · New person</li>
              </ul>
            </div>
          </div>
        </aside>

        <main className="flex flex-1 flex-col">
          <header className="flex h-16 items-center gap-4 border-b border-slate-200/70 bg-white/80 px-4 shadow-sm backdrop-blur-md dark:border-slate-800/80 dark:bg-slate-900/60">
            <div className="relative w-full max-w-xl">
              <input
                id="global-search"
                type="text"
                placeholder="Search by name, location, or profession..."
                value={searchTerm}
                onChange={(event) => setSearchTerm(event.target.value)}
                onFocus={() => setView('search')}
                className={cn(
                  'w-full rounded-full border px-12 py-2 text-sm shadow-sm transition focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/40',
                  darkMode
                    ? 'border-slate-700 bg-slate-900/70 placeholder:text-slate-500 text-slate-200'
                    : 'border-slate-200 bg-white placeholder:text-slate-400 text-slate-800'
                )}
              />
              <span className="pointer-events-none absolute inset-y-0 left-4 flex items-center text-slate-400">
                🔎
              </span>
            </div>

            <div className="hidden items-center gap-2 md:flex">
              <button
                onClick={undo}
                className="rounded-full border border-slate-200/60 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 shadow-sm transition hover:border-indigo-300 hover:text-indigo-500 dark:border-slate-700 dark:bg-slate-900/70 dark:text-slate-300 dark:hover:text-indigo-300"
              >
                Undo
              </button>
              <button
                onClick={redo}
                className="rounded-full border border-slate-200/60 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 shadow-sm transition hover:border-indigo-300 hover:text-indigo-500 dark:border-slate-700 dark:bg-slate-900/70 dark:text-slate-300 dark:hover:text-indigo-300"
              >
                Redo
              </button>
              <span className="h-6 w-px bg-slate-200/60 dark:bg-slate-700/80" />
              <button
                onClick={() => fileInputRef.current?.click()}
                className="rounded-full border border-slate-200/60 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 shadow-sm transition hover:border-indigo-300 hover:text-indigo-500 dark:border-slate-700 dark:bg-slate-900/70 dark:text-slate-300 dark:hover:text-indigo-300"
              >
                Import
              </button>
              <button
                onClick={handleExportData}
                className="rounded-full border border-slate-200/60 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 shadow-sm transition hover:border-indigo-300 hover:text-indigo-500 dark:border-slate-700 dark:bg-slate-900/70 dark:text-slate-300 dark:hover:text-indigo-300"
              >
                Export
              </button>
              <button
                onClick={handleDownloadImage}
                className="rounded-full border border-slate-200/60 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 shadow-sm transition hover:border-indigo-300 hover:text-indigo-500 dark:border-slate-700 dark:bg-slate-900/70 dark:text-slate-300 dark:hover:text-indigo-300"
              >
                PNG
              </button>
              <button
                onClick={handleDownloadPdf}
                className="rounded-full border border-slate-200/60 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 shadow-sm transition hover:border-indigo-300 hover:text-indigo-500 dark:border-slate-700 dark:bg-slate-900/70 dark:text-slate-300 dark:hover:text-indigo-300"
              >
                PDF
              </button>
            </div>

            <div className="flex items-center gap-3">
              <button
                onClick={() => setDarkMode((prev) => !prev)}
                className="flex h-10 w-10 items-center justify-center rounded-full border border-transparent bg-slate-900 text-lg text-yellow-400 shadow-inner shadow-slate-900/60 transition hover:scale-95 dark:bg-slate-100 dark:text-slate-900"
                title="Toggle theme"
              >
                {darkMode ? '☀️' : '🌙'}
              </button>

              <button
                onClick={() => setShowSettings(true)}
                className={cn(
                  'group relative flex items-center overflow-hidden rounded-full border border-slate-200/60 bg-white/80 px-4 py-2 text-sm font-semibold shadow-sm transition-all hover:border-indigo-400 hover:shadow-indigo-200 dark:border-slate-700 dark:bg-slate-900/70 dark:hover:border-indigo-500/80'
                )}
                title="Open settings"
              >
                <span className="text-lg transition-transform duration-300 group-hover:scale-110">⚙️</span>
                <span className="ml-0 max-w-0 translate-x-[-8px] overflow-hidden whitespace-nowrap text-indigo-600 transition-all duration-300 group-hover:ml-2 group-hover:max-w-[120px] group-hover:translate-x-0 dark:text-indigo-300">
                  Settings
                </span>
              </button>
            </div>
          </header>

          <input
            ref={fileInputRef}
            type="file"
            accept="application/json"
            onChange={handleImportData}
            className="hidden"
          />

          <div className="relative flex-1 overflow-hidden">
            <div
              className={cn(
                'absolute inset-0 transition',
                showSettings && 'pointer-events-none blur-md opacity-60'
              )}
            >
              {people.length ? (
                renderCurrentView()
              ) : (
                <div className="flex h-full flex-col items-center justify-center gap-6 text-center">
                  <div className="rounded-full bg-indigo-500/10 p-6 text-4xl">🌱</div>
                  <div className="space-y-2">
                    <h2 className="text-xl font-semibold text-slate-700 dark:text-slate-200">
                      Start mapping your story
                    </h2>
                    <p className="max-w-md text-sm text-slate-500 dark:text-slate-400">
                      Add your first family member to unlock the interactive tree, rich insights, and animated timelines.
                    </p>
                  </div>
                  <button
                    onClick={() => {
                      setEditingPerson(createEmptyPerson());
                      setShowAddForm(true);
                    }}
                    className="rounded-full bg-indigo-500 px-6 py-2 text-sm font-semibold text-white shadow-lg shadow-indigo-500/20 transition hover:bg-indigo-600 hover:shadow-indigo-500/30"
                  >
                    Add your first person
                  </button>
                </div>
              )}
            </div>
          </div>
        </main>
      </div>

      {selectedPerson && (
        <PersonDetailsPanel
          darkMode={darkMode}
          person={selectedPerson}
          people={people}
          settings={treeSettings}
          onClose={() => setSelectedPerson(null)}
          onEdit={() => {
            setEditingPerson(selectedPerson);
            setShowAddForm(true);
          }}
          onDelete={() => handleDeletePerson(selectedPerson.id)}
        />
      )}

      {showSettings && (
        <SettingsModal
          darkMode={darkMode}
          onClose={() => setShowSettings(false)}
          settings={treeSettings}
          onUpdate={setTreeSettings}
          onReset={() => setTreeSettings(defaultTreeSettings)}
          onToggleDarkMode={() => setDarkMode((prev) => !prev)}
          onResetView={handleResetView}
        />
      )}

      {(showAddForm || editingPerson) && (
        <PersonForm
          darkMode={darkMode}
          people={people}
          person={editingPerson ?? undefined}
          onCancel={() => {
            setShowAddForm(false);
            setEditingPerson(null);
          }}
          onSave={handleSavePerson}
        />
      )}
    </div>
  );
};

type TreeViewProps = {
  people: Person[];
  selectedPerson: Person | null;
  hoveredPerson: Person | null;
  setSelectedPerson: (person: Person | null) => void;
  setHoveredPerson: (person: Person | null) => void;
  treeSettings: TreeSettings;
  zoomLevel: number;
  setZoomLevel: React.Dispatch<React.SetStateAction<number>>;
  panOffset: { x: number; y: number };
  setPanOffset: React.Dispatch<React.SetStateAction<{ x: number; y: number }>>;
  darkMode: boolean;
  onEditPerson: (person: Person) => void;
  treeCanvasRef: React.MutableRefObject<HTMLDivElement | null>;
};

const TreeView = ({
  people,
  selectedPerson,
  hoveredPerson,
  setSelectedPerson,
  setHoveredPerson,
  treeSettings,
  zoomLevel,
  setZoomLevel,
  panOffset,
  setPanOffset,
  darkMode,
  onEditPerson,
  treeCanvasRef
}: TreeViewProps) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [viewport, setViewport] = useState({ width: 1280, height: 720 });
  const isDraggingRef = useRef(false);
  const dragStartRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const panStartRef = useRef(panOffset);

  useEffect(() => {
    if (!containerRef.current) return;
    treeCanvasRef.current = containerRef.current;
    const observer = new ResizeObserver((entries) => {
      const [entry] = entries;
      if (entry) {
        const { width, height } = entry.contentRect;
        setViewport({
          width: Math.max(width, 640),
          height: Math.max(height, 480)
        });
      }
    });
    observer.observe(containerRef.current);
    return () => {
      observer.disconnect();
      if (treeCanvasRef.current === containerRef.current) {
        treeCanvasRef.current = null;
      }
    };
  }, [treeCanvasRef]);

  const positions = useMemo(
    () => computeTreePositions(people, treeSettings, viewport.width),
    [people, treeSettings, viewport.width]
  );

  const clampZoom = useCallback(
    (value: number) => Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, value)),
    []
  );

  const handleWheel = useCallback(
    (event: WheelEvent<HTMLDivElement>) => {
      event.preventDefault();
      if (!containerRef.current) return;
      const delta = event.deltaY > 0 ? -ZOOM_STEP : ZOOM_STEP;
      const nextZoom = clampZoom(zoomLevel + delta);
      if (nextZoom === zoomLevel) return;
      const rect = containerRef.current.getBoundingClientRect();
      const offsetX = event.clientX - rect.left;
      const offsetY = event.clientY - rect.top;
      const scale = nextZoom / zoomLevel;
      setPanOffset((prev) => ({
        x: offsetX - (offsetX - prev.x) * scale,
        y: offsetY - (offsetY - prev.y) * scale
      }));
      setZoomLevel(nextZoom);
    },
    [clampZoom, setPanOffset, setZoomLevel, zoomLevel]
  );

  const handleMouseDown = useCallback((event: MouseEvent<HTMLDivElement>) => {
    if ((event.target as HTMLElement).closest('[data-node="true"]')) return;
    isDraggingRef.current = true;
    dragStartRef.current = { x: event.clientX, y: event.clientY };
    panStartRef.current = panOffset;
  }, [panOffset]);

  const handleMouseMove = useCallback((event: MouseEvent<HTMLDivElement>) => {
    if (!isDraggingRef.current) return;
    const dx = event.clientX - dragStartRef.current.x;
    const dy = event.clientY - dragStartRef.current.y;
    setPanOffset({
      x: panStartRef.current.x + dx,
      y: panStartRef.current.y + dy
    });
  }, [setPanOffset]);

  const handleMouseUp = useCallback(() => {
    isDraggingRef.current = false;
  }, []);

  useEffect(() => {
    const stopDragging = () => {
      isDraggingRef.current = false;
    };
    window.addEventListener('mouseup', stopDragging);
    window.addEventListener('mouseleave', stopDragging);
    return () => {
      window.removeEventListener('mouseup', stopDragging);
      window.removeEventListener('mouseleave', stopDragging);
    };
  }, []);

  const fitToView = useCallback(() => {
    if (!containerRef.current || !positions.size) return;
    const rect = containerRef.current.getBoundingClientRect();
    let minX = Number.POSITIVE_INFINITY;
    let maxX = Number.NEGATIVE_INFINITY;
    let minY = Number.POSITIVE_INFINITY;
    let maxY = Number.NEGATIVE_INFINITY;

    positions.forEach((pos) => {
      minX = Math.min(minX, pos.x);
      maxX = Math.max(maxX, pos.x + treeSettings.boxWidth);
      minY = Math.min(minY, pos.y);
      maxY = Math.max(maxY, pos.y + treeSettings.boxHeight);
    });

    const contentWidth = maxX - minX;
    const contentHeight = maxY - minY;
    if (!contentWidth || !contentHeight) return;

    const scaleX = rect.width / (contentWidth + treeSettings.nodeSpacing * 2);
    const scaleY = rect.height / (contentHeight + treeSettings.levelSpacing * 2);
    const nextZoom = clampZoom(Math.min(scaleX, scaleY));
    setZoomLevel(nextZoom);

    const centerX = minX + contentWidth / 2;
    const centerY = minY + contentHeight / 2;

    setPanOffset({
      x: rect.width / 2 - centerX * nextZoom,
      y: rect.height / 2 - centerY * nextZoom
    });
  }, [
    clampZoom,
    positions,
    setPanOffset,
    setZoomLevel,
    treeSettings.boxHeight,
    treeSettings.boxWidth,
    treeSettings.levelSpacing,
    treeSettings.nodeSpacing
  ]);

  useEffect(() => {
    if (
      !treeSettings.autoCenterSelected ||
      !selectedPerson ||
      !positions.size ||
      !containerRef.current
    ) {
      return;
    }
    const pos = positions.get(selectedPerson.id);
    if (!pos) return;
    const rect = containerRef.current.getBoundingClientRect();
    setPanOffset({
      x: rect.width / 2 - (pos.x + treeSettings.boxWidth / 2) * zoomLevel,
      y: rect.height / 2 - (pos.y + treeSettings.boxHeight / 2) * zoomLevel
    });
  }, [
    positions,
    selectedPerson,
    setPanOffset,
    treeSettings.autoCenterSelected,
    treeSettings.boxHeight,
    treeSettings.boxWidth,
    zoomLevel
  ]);

  const nodeRadius =
    treeSettings.nodeShape === 'pill'
      ? treeSettings.boxHeight / 2
      : treeSettings.nodeShape === 'soft'
      ? 24
      : 14;

  const backgroundStyle: React.CSSProperties = treeSettings.showGridBackdrop
    ? {
        backgroundColor: treeSettings.backgroundColor,
        backgroundImage: `linear-gradient(to right, ${treeSettings.backgroundColor} 0, ${treeSettings.backgroundColor} 88%, ${treeSettings.backgroundColor}dd 88%, ${treeSettings.backgroundColor}dd 100%), linear-gradient(to bottom, ${treeSettings.backgroundColor} 0, ${treeSettings.backgroundColor} 88%, ${treeSettings.backgroundColor}dd 88%, ${treeSettings.backgroundColor}dd 100%)`,
        backgroundSize: '64px 64px'
      }
    : { backgroundColor: treeSettings.backgroundColor };

  const connectionStroke = treeSettings.connectionColor;

  const renderConnections = () => {
    const lines: JSX.Element[] = [];
    const processed = new Set<string>();

    const buildPath = (
      from: Coordinate,
      to: Coordinate,
      style: ConnectionStyle
    ) => {
      const startX = from.x + treeSettings.boxWidth / 2;
      const startY = from.y + treeSettings.boxHeight;
      const endX = to.x + treeSettings.boxWidth / 2;
      const endY = to.y;

      if (style === 'straight') {
        return `M ${startX} ${startY} L ${endX} ${endY}`;
      }

      if (style === 'orthogonal') {
        const midY = (startY + endY) / 2;
        return `M ${startX} ${startY} L ${startX} ${midY} L ${endX} ${midY} L ${endX} ${endY}`;
      }

      const controlY = (startY + endY) / 2;
      return `M ${startX} ${startY} Q ${startX} ${controlY} ${(startX + endX) / 2} ${controlY} T ${endX} ${endY}`;
    };

    people.forEach((person) => {
      const from = positions.get(person.id);
      if (!from) return;

      (person.parents ?? []).forEach((parentId) => {
        const key = `${parentId}-${person.id}`;
        if (processed.has(key)) return;
        processed.add(key);
        const parentPos = positions.get(parentId);
        if (!parentPos) return;
        lines.push(
          <path
            key={key}
            d={buildPath(parentPos, from, treeSettings.connectionStyle)}
            fill="none"
            stroke={connectionStroke}
            strokeWidth={1.6}
            strokeOpacity={0.45}
          />
        );
      });

      (person.partners ?? []).forEach((partnerLink) => {
        const partnerPos = positions.get(partnerLink.personId);
        if (!partnerPos) return;
        const key = ['partner', person.id, partnerLink.personId].sort().join('-');
        if (processed.has(key)) return;
        processed.add(key);
        const y = from.y + treeSettings.boxHeight / 2;
        const partnerY = partnerPos.y + treeSettings.boxHeight / 2;
        lines.push(
          <line
            key={key}
            x1={from.x + treeSettings.boxWidth}
            y1={y}
            x2={partnerPos.x}
            y2={partnerY}
            stroke={
              partnerLink.type === 'divorced'
                ? '#ef4444'
                : partnerLink.type === 'married'
                ? '#ec4899'
                : connectionStroke
            }
            strokeWidth={partnerLink.type === 'married' ? 2 : 1.5}
            strokeDasharray={
              partnerLink.type === 'divorced'
                ? '6,6'
                : partnerLink.type === 'relationship'
                ? '8,8'
                : undefined
            }
            strokeOpacity={0.55}
          />
        );

        if (treeSettings.showRelationshipLabels) {
          const midX = (from.x + partnerPos.x + treeSettings.boxWidth) / 2;
          const midY = (y + partnerY) / 2;
          lines.push(
            <text
              key={`${key}-label`}
              x={midX}
              y={midY - 4}
              textAnchor="middle"
              fontSize={10}
              fill={darkMode ? '#cbd5f5' : '#475569'}
            >
              {partnerLink.type}
            </text>
          );
        }
      });
    });

    return lines;
  };

  const renderPerson = (person: Person) => {
    const pos = positions.get(person.id);
    if (!pos) return null;

    const isSelected = selectedPerson?.id === person.id;
    const isHovered = hoveredPerson?.id === person.id;
    const age = calculateAge(person.birthDate, person.deathDate);
    const genderColor =
      person.gender === 'male'
        ? treeSettings.maleColor
        : person.gender === 'female'
        ? treeSettings.femaleColor
        : treeSettings.otherColor;

    const compact = treeSettings.compactCards;
    const photoSize = treeSettings.showPhotos ? (compact ? 44 : 56) : 0;
    const nameX = treeSettings.showPhotos ? (compact ? 64 : 72) : treeSettings.boxWidth / 2;
    const nameY = treeSettings.showPhotos ? (compact ? 28 : 32) : (compact ? 24 : 28);
    const lineGap = compact ? 12 : 16;
    const photoY = treeSettings.showPhotos ? (compact ? 12 : 14) : 0;
    const hoverGlow =
      treeSettings.enableHoverGlow && isHovered
        ? `drop-shadow(0 0 18px ${treeSettings.highlightColor}66)`
        : undefined;
    const baseShadow = treeSettings.enableDepthShadows
      ? 'drop-shadow(0 8px 24px rgba(15, 23, 42, 0.18))'
      : undefined;

    return (
      <g
        key={person.id}
        transform={`translate(${pos.x}, ${pos.y})`}
        data-node="true"
        onMouseEnter={() => setHoveredPerson(person)}
        onMouseLeave={() => setHoveredPerson(null)}
        onClick={() => setSelectedPerson(person)}
        onDoubleClick={() => onEditPerson(person)}
        className={cn(
          'cursor-pointer',
          treeSettings.enableAnimations && 'transition-all duration-200 ease-out'
        )}
        style={{
          filter: isSelected
            ? `drop-shadow(0 0 14px ${treeSettings.highlightColor}88)`
            : hoverGlow ?? baseShadow,
          transform: treeSettings.enableAnimations && isHovered ? 'translateY(-6px)' : undefined
        }}
      >
        <rect
          width={treeSettings.boxWidth}
          height={treeSettings.boxHeight}
          rx={nodeRadius}
          fill={genderColor}
          stroke={isSelected ? treeSettings.highlightColor : isHovered ? treeSettings.accentColor : '#cbd5f5'}
          strokeWidth={isSelected ? 3 : 1.5}
          opacity={person.deathDate ? 0.8 : 1}
        />

        {treeSettings.showPhotos && person.photo && (
          <>
            <clipPath id={`photo-${person.id}`}>
              <rect x={12} y={photoY} width={photoSize} height={photoSize} rx={16} />
            </clipPath>
            <image
              href={person.photo}
              x={12}
              y={photoY}
              width={photoSize}
              height={photoSize}
              clipPath={`url(#photo-${person.id})`}
              preserveAspectRatio="xMidYMid slice"
            />
            <rect
              x={12}
              y={photoY}
              width={photoSize}
              height={photoSize}
              rx={16}
              fill="none"
              stroke="rgba(255,255,255,0.5)"
              strokeWidth={1.2}
            />
          </>
        )}

        <text
          x={nameX}
          y={nameY}
          textAnchor={treeSettings.showPhotos ? 'start' : 'middle'}
          fontSize={treeSettings.fontSize + 2}
          fontWeight={600}
          fill={treeSettings.textColor}
        >
          {person.givenNames} {person.surname}
        </text>

        {treeSettings.showNicknames && person.nickname && (
          <text
            x={nameX}
            y={nameY + lineGap}
            textAnchor={treeSettings.showPhotos ? 'start' : 'middle'}
            fontSize={treeSettings.fontSize - 2}
            fill={darkMode ? '#cbd5f5' : '#475569'}
            fontStyle="italic"
          >
            “{person.nickname}”
          </text>
        )}

        {treeSettings.showBirthDates && person.birthDate && (
          <text
            x={nameX}
            y={nameY + lineGap * 2}
            textAnchor={treeSettings.showPhotos ? 'start' : 'middle'}
            fontSize={treeSettings.fontSize - 2}
            fill={darkMode ? '#94a3b8' : '#64748b'}
          >
            Born {formatDate(person.birthDate)}
          </text>
        )}

        {treeSettings.showDeathDates && person.deathDate && (
          <text
            x={nameX}
            y={nameY + lineGap * 3}
            textAnchor={treeSettings.showPhotos ? 'start' : 'middle'}
            fontSize={treeSettings.fontSize - 2}
            fill={darkMode ? '#94a3b8' : '#64748b'}
          >
            Died {formatDate(person.deathDate)}
          </text>
        )}

        {treeSettings.showAge && age !== null && (
          <text
            x={nameX}
            y={nameY + lineGap * 4}
            textAnchor={treeSettings.showPhotos ? 'start' : 'middle'}
            fontSize={treeSettings.fontSize - 3}
            fill={darkMode ? '#cbd5f5' : '#475569'}
          >
            Age {age}
          </text>
        )}

        {treeSettings.showOccupation && person.profession && (
          <text
            x={nameX}
            y={
              treeSettings.showPhotos
                ? treeSettings.boxHeight - (compact ? 16 : 18)
                : treeSettings.boxHeight - (compact ? 16 : 20)
            }
            textAnchor={treeSettings.showPhotos ? 'start' : 'middle'}
            fontSize={treeSettings.fontSize - 3}
            fill={darkMode ? '#cbd5f5' : '#475569'}
          >
            {person.profession}
          </text>
        )}
      </g>
    );
  };

  return (
    <div
      ref={containerRef}
      className="relative h-full w-full select-none overflow-hidden"
      style={backgroundStyle}
      onWheel={handleWheel}
      onMouseDown={handleMouseDown}
      onMouseMove={handleMouseMove}
      onMouseUp={handleMouseUp}
    >
      <div className="pointer-events-none absolute inset-0">
        <svg
          className="h-full w-full"
          style={{
            transform: `translate(${panOffset.x}px, ${panOffset.y}px) scale(${zoomLevel})`,
            transformOrigin: 'top left'
          }}
        >
          <defs>
            <filter id="nodeShadow" x="-20%" y="-20%" width="140%" height="140%">
              <feDropShadow dx="0" dy="12" stdDeviation="12" floodOpacity="0.15" />
            </filter>
          </defs>
          {renderConnections()}
          {people.map(renderPerson)}
        </svg>
      </div>

      <div className="pointer-events-auto absolute top-4 right-4 flex flex-col gap-2">
        <div className="flex items-center gap-2 rounded-full border border-white/20 bg-white/80 px-3 py-2 shadow backdrop-blur dark:border-slate-700/70 dark:bg-slate-900/70">
          <button
            onClick={() => setZoomLevel((prev) => clampZoom(prev + ZOOM_STEP))}
            className="h-8 w-8 rounded-full bg-indigo-500 text-sm font-semibold text-white shadow transition hover:bg-indigo-600"
            title="Zoom in"
          >
            +
          </button>
          <button
            onClick={() => setZoomLevel((prev) => clampZoom(prev - ZOOM_STEP))}
            className="h-8 w-8 rounded-full bg-indigo-500 text-sm font-semibold text-white shadow transition hover:bg-indigo-600"
            title="Zoom out"
          >
            −
          </button>
          <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
            {Math.round(zoomLevel * 100)}%
          </span>
        </div>
        <button
          onClick={fitToView}
          className="rounded-full border border-white/20 bg-white/80 px-3 py-2 text-xs font-semibold text-slate-600 shadow transition hover:border-indigo-300 hover:text-indigo-500 dark:border-slate-700/80 dark:bg-slate-900/80 dark:text-slate-200 dark:hover:text-indigo-300"
        >
          Fit to view
        </button>
        <button
          onClick={() => {
            setZoomLevel(1);
            setPanOffset({ x: 0, y: 0 });
          }}
          className="rounded-full border border-white/20 bg-white/80 px-3 py-2 text-xs font-semibold text-slate-600 shadow transition hover:border-indigo-300 hover:text-indigo-500 dark:border-slate-700/80 dark:bg-slate-900/80 dark:text-slate-200 dark:hover:text-indigo-300"
        >
          Reset view
        </button>
        {selectedPerson && (
          <button
            onClick={() => {
              const pos = positions.get(selectedPerson.id);
              if (!pos || !containerRef.current) return;
              const rect = containerRef.current.getBoundingClientRect();
              setPanOffset({
                x: rect.width / 2 - (pos.x + treeSettings.boxWidth / 2) * zoomLevel,
                y: rect.height / 2 - (pos.y + treeSettings.boxHeight / 2) * zoomLevel
              });
            }}
            className="rounded-full border border-white/20 bg-white/80 px-3 py-2 text-xs font-semibold text-slate-600 shadow transition hover:border-indigo-300 hover:text-indigo-500 dark:border-slate-700/80 dark:bg-slate-900/80 dark:text-slate-200 dark:hover:text-indigo-300"
          >
            Center selected
          </button>
        )}
      </div>

      {treeSettings.showMiniMap && positions.size > 0 && (
        <div className="pointer-events-none absolute bottom-4 right-4 h-32 w-48 overflow-hidden rounded-xl border border-white/30 bg-white/70 shadow-xl backdrop-blur dark:border-slate-700/60 dark:bg-slate-900/70">
          <svg className="h-full w-full">
            {people.map((person) => {
              const pos = positions.get(person.id);
              if (!pos) return null;
              const scale = 0.08;
              return (
                <rect
                  key={person.id}
                  x={pos.x * scale}
                  y={pos.y * scale}
                  width={treeSettings.boxWidth * scale}
                  height={treeSettings.boxHeight * scale}
                  fill={
                    selectedPerson?.id === person.id
                      ? treeSettings.highlightColor
                      : treeSettings.connectionColor
                  }
                  fillOpacity={selectedPerson?.id === person.id ? 0.9 : 0.5}
                  rx={4}
                />
              );
            })}
          </svg>
        </div>
      )}
    </div>
  );
};

type StatsViewProps = {
  darkMode: boolean;
  statistics: StatisticsSummary;
};

const StatsView = ({ darkMode, statistics }: StatsViewProps) => {
  const genderTotal =
    statistics.genderCounts.male +
    statistics.genderCounts.female +
    statistics.genderCounts.other || 1;

  return (
    <div className="h-full overflow-auto px-8 py-10">
      <div className="mx-auto flex max-w-6xl flex-col gap-10">
        <header className="space-y-2">
          <p className="text-sm uppercase tracking-[0.35em] text-indigo-500">
            Intelligence
          </p>
          <h2 className="text-3xl font-semibold text-slate-900 dark:text-slate-50">
            Family insights at a glance
          </h2>
          <p className="max-w-2xl text-sm text-slate-500 dark:text-slate-400">
            Understand the shape of your tree with live metrics, demographic breakdowns, and quick highlights.
          </p>
        </header>

        <section className="grid gap-4 md:grid-cols-4">
          <article className="rounded-2xl bg-white/80 p-5 shadow-soft transition dark:bg-slate-900/70">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
              Total people
            </p>
            <p className="mt-3 text-3xl font-semibold text-slate-900 dark:text-white">
              {statistics.total}
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {statistics.surnames.slice(0, 3).join(', ') || 'Add more relatives to begin'}
            </p>
          </article>

          <article className="rounded-2xl bg-white/80 p-5 shadow-soft transition dark:bg-slate-900/70">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
              Living relatives
            </p>
            <p className="mt-3 text-3xl font-semibold text-emerald-500">
              {statistics.living}
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {statistics.total
                ? `${Math.round((statistics.living / statistics.total) * 100)}% of the tree`
                : '—'}
            </p>
          </article>

          <article className="rounded-2xl bg-white/80 p-5 shadow-soft transition dark:bg-slate-900/70">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
              Average age
            </p>
            <p className="mt-3 text-3xl font-semibold text-indigo-500">
              {statistics.averageAge ? `${statistics.averageAge}` : '—'}
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Including {statistics.total} recorded people
            </p>
          </article>

          <article className="rounded-2xl bg-white/80 p-5 shadow-soft transition dark:bg-slate-900/70">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
              Distinct surnames
            </p>
            <p className="mt-3 text-3xl font-semibold text-purple-500">
              {statistics.surnames.length}
            </p>
            <div className="mt-2 flex flex-wrap gap-2 text-xs text-slate-500 dark:text-slate-400">
              {statistics.surnames.slice(0, 4).map((surname) => (
                <span
                  key={surname}
                  className="rounded-full bg-indigo-500/10 px-3 py-1 text-indigo-600 dark:text-indigo-300"
                >
                  {surname}
                </span>
              ))}
              {statistics.surnames.length > 4 && <span>+{statistics.surnames.length - 4} more</span>}
            </div>
          </article>
        </section>

        <section className="grid gap-6 lg:grid-cols-2">
          <article className="rounded-2xl bg-white/80 p-6 shadow-lg shadow-indigo-500/10 dark:bg-slate-900/70">
            <h3 className="text-sm font-semibold text-slate-700 dark:text-slate-200">
              Gender distribution
            </h3>
            <div className="mt-4 flex items-end gap-4">
              {(['male', 'female', 'other'] as Array<keyof StatisticsSummary['genderCounts']>).map(
                (gender) => {
                  const value = statistics.genderCounts[gender];
                  const ratio = value / genderTotal;
                  const height = Math.max(16, ratio * 160);
                  return (
                    <div key={gender} className="flex-1 text-center">
                      <div
                        className={cn(
                          'mx-auto w-16 rounded-t-2xl bg-gradient-to-br from-indigo-400 to-indigo-600 shadow-inner shadow-indigo-500/40',
                          gender === 'female' && 'from-pink-400 to-pink-500',
                          gender === 'other' && 'from-purple-400 to-purple-500'
                        )}
                        style={{ height }}
                      />
                      <p className="mt-2 text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                        {gender}
                      </p>
                      <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
                        {value}
                      </p>
                    </div>
                  );
                }
              )}
            </div>
          </article>

          <article className="rounded-2xl bg-white/80 p-6 shadow-lg shadow-amber-500/10 dark:bg-slate-900/70">
            <h3 className="text-sm font-semibold text-slate-700 dark:text-slate-200">
              Prominent professions
            </h3>
            <ul className="mt-4 space-y-3">
              {statistics.professions.length ? (
                statistics.professions.map(([role, count]) => (
                  <li
                    key={role}
                    className="flex items-center justify-between rounded-xl border border-slate-200/60 bg-white/60 px-3 py-2 text-sm text-slate-600 shadow-sm backdrop-blur-sm transition dark:border-slate-800/70 dark:bg-slate-900/60 dark:text-slate-300"
                  >
                    <span>{role}</span>
                    <span className="text-xs font-semibold text-indigo-500">{count}</span>
                  </li>
                ))
              ) : (
                <p className="text-sm text-slate-500 dark:text-slate-400">
                  Add occupations to people to populate this section.
                </p>
              )}
            </ul>
          </article>
        </section>

        {statistics.oldest && (
          <section className="rounded-2xl bg-gradient-to-br from-indigo-500/10 via-purple-500/10 to-transparent p-6 shadow-inner shadow-indigo-500/20 dark:from-indigo-500/20 dark:via-purple-500/20">
            <h3 className="text-sm font-semibold uppercase tracking-wide text-indigo-600 dark:text-indigo-300">
              Oldest recorded ancestor
            </h3>
            <div className="mt-4 flex flex-wrap items-center gap-6">
              <div className="rounded-full bg-white/60 p-3 text-3xl shadow dark:bg-slate-900/60">
                🧬
              </div>
              <div>
                <p className="text-xl font-semibold text-slate-900 dark:text-white">
                  {statistics.oldest.givenNames} {statistics.oldest.surname}
                </p>
                <p className="text-sm text-slate-600 dark:text-slate-300">
                  Born {statistics.oldest.birthDate ? formatDate(statistics.oldest.birthDate) : '—'}
                </p>
                {statistics.oldest.profession && (
                  <p className="text-sm text-slate-500 dark:text-slate-400">
                    {statistics.oldest.profession}
                  </p>
                )}
              </div>
            </div>
          </section>
        )}
      </div>
    </div>
  );
};

type TimelineViewProps = {
  darkMode: boolean;
  events: LifeEvent[];
  people: Person[];
  onSelectPerson: (personId: string) => void;
};

const TimelineView = ({ darkMode, events, people, onSelectPerson }: TimelineViewProps) => {
  const peopleMap = useMemo(() => {
    const map = new Map<string, Person>();
    people.forEach((person) => map.set(person.id, person));
    return map;
  }, [people]);

  return (
    <div className="h-full overflow-auto px-8 py-10">
      <div className="mx-auto flex max-w-4xl flex-col gap-8">
        <div className="space-y-3">
          <p className="text-sm uppercase tracking-[0.35em] text-indigo-500">
            Timeline
          </p>
          <h2 className="text-3xl font-semibold text-slate-900 dark:text-slate-50">
            A living history of your family
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Explore major milestones, relationships, and life events as a flowing story. Hover to focus, click to jump into the tree.
          </p>
        </div>

        <div className="relative">
          <div className="absolute left-6 top-0 bottom-0 w-px bg-gradient-to-b from-indigo-500 via-purple-500/80 to-transparent" />
          <div className="space-y-6">
            {events.length === 0 && (
              <div className="rounded-2xl border border-dashed border-slate-300/70 bg-white/70 p-6 text-sm text-slate-500 dark:border-slate-700 dark:bg-slate-900/70 dark:text-slate-400">
                Add birth, marriage, and other key dates to populate the family timeline.
              </div>
            )}
            {events.map((event, index) => {
              const relatedPeople = (event.relatedPersonIds ?? [])
                .map((id) => peopleMap.get(id))
                .filter((person): person is Person => Boolean(person));
              const primary = relatedPeople[0];
              const accent =
                event.type === 'birth'
                  ? 'from-emerald-500 to-emerald-400'
                  : event.type === 'death'
                  ? 'from-slate-500 to-slate-400'
                  : event.type === 'marriage'
                  ? 'from-pink-500 to-fuchsia-400'
                  : 'from-indigo-500 to-purple-500';

              return (
                <article
                  key={event.id ?? `${event.title}-${index}`}
                  className="relative ml-12 flex gap-6 rounded-2xl border border-transparent bg-white/80 p-5 shadow-lg shadow-slate-900/10 transition hover:-translate-y-1 hover:shadow-xl dark:bg-slate-900/70 dark:shadow-black/30"
                >
                  <div
                    className={cn(
                      'absolute -left-12 top-6 flex h-10 w-10 items-center justify-center rounded-full bg-gradient-to-br text-lg text-white shadow-lg shadow-indigo-500/30',
                      accent
                    )}
                  >
                    {event.icon ?? '⭐'}
                  </div>
                  <div className="flex-1 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <h3 className="text-lg font-semibold text-slate-800 dark:text-slate-100">
                        {event.title}
                      </h3>
                      <time className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                        {event.date ? formatDate(event.date) : 'Date unknown'}
                      </time>
                    </div>
                    {event.description && (
                      <p className="text-sm text-slate-500 dark:text-slate-400">
                        {event.description}
                      </p>
                    )}
                    {event.location && (
                      <p className="text-xs uppercase tracking-[0.3em] text-slate-400 dark:text-slate-500">
                        {event.location}
                      </p>
                    )}
                    {primary && (
                      <button
                        onClick={() => onSelectPerson(primary.id)}
                        className="inline-flex items-center gap-2 rounded-full bg-indigo-500/10 px-3 py-1 text-xs font-semibold text-indigo-600 transition hover:bg-indigo-500/20 dark:text-indigo-300"
                      >
                        View {primary.givenNames}
                      </button>
                    )}
                    {relatedPeople.length > 1 && (
                      <div className="flex flex-wrap gap-2 text-xs text-slate-500 dark:text-slate-400">
                        {relatedPeople.slice(1).map((person) => (
                          <button
                            key={person.id}
                            onClick={() => onSelectPerson(person.id)}
                            className="rounded-full border border-slate-200/70 px-3 py-1 transition hover:border-indigo-300 hover:text-indigo-500 dark:border-slate-700 dark:hover:border-indigo-500/80 dark:hover:text-indigo-300"
                          >
                            {person.givenNames} {person.surname}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};

type CalendarViewProps = {
  darkMode: boolean;
  people: Person[];
  onSelectPerson: (personId: string) => void;
};

const CalendarView = ({ darkMode, people, onSelectPerson }: CalendarViewProps) => {
  const upcoming = useMemo(() => {
    const today = new Date();
    const items: Array<{
      id: string;
      date: Date;
      person: Person;
      type: 'birthday' | 'memorial';
      age?: number | null;
    }> = [];

    people.forEach((person) => {
      if (person.birthDate && !person.deathDate) {
        const birth = new Date(person.birthDate);
        const next = new Date(today.getFullYear(), birth.getMonth(), birth.getDate());
        if (next < today) {
          next.setFullYear(today.getFullYear() + 1);
        }
        items.push({
          id: `${person.id}-birthday`,
          date: next,
          person,
          type: 'birthday',
          age: calculateAge(person.birthDate)
        });
      }

      if (person.deathDate) {
        const death = new Date(person.deathDate);
        const memorial = new Date(today.getFullYear(), death.getMonth(), death.getDate());
        if (memorial < today) {
          memorial.setFullYear(today.getFullYear() + 1);
        }
        items.push({
          id: `${person.id}-memorial`,
          date: memorial,
          person,
          type: 'memorial'
        });
      }
    });

    return items.sort((a, b) => a.date.getTime() - b.date.getTime()).slice(0, 24);
  }, [people]);

  const grouped = useMemo(() => {
    const map = new Map<string, typeof upcoming>();
    upcoming.forEach((item) => {
      const key = item.date.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
      if (!map.has(key)) {
        map.set(key, []);
      }
      map.get(key)!.push(item);
    });
    return map;
  }, [upcoming]);

  return (
    <div className="h-full overflow-auto px-8 py-10">
      <div className="mx-auto flex max-w-5xl flex-col gap-8">
        <header className="space-y-3">
          <p className="text-sm uppercase tracking-[0.35em] text-indigo-500">Calendar</p>
          <h2 className="text-3xl font-semibold text-slate-900 dark:text-slate-50">
            Celebrate and remember together
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Upcoming birthdays and memorial dates, grouped by month to help you plan reach-outs and gatherings.
          </p>
        </header>

        {upcoming.length === 0 && (
          <div className="rounded-2xl border border-dashed border-slate-300/70 bg-white/70 p-6 text-sm text-slate-500 dark:border-slate-700 dark:bg-slate-900/70 dark:text-slate-400">
            Add birth and death dates to populate the family calendar.
          </div>
        )}

        <div className="grid gap-5 lg:grid-cols-2">
          {Array.from(grouped.entries()).map(([month, items]) => (
            <section
              key={month}
              className="rounded-2xl border border-slate-200/60 bg-white/80 p-5 shadow-sm transition hover:-translate-y-0.5 hover:shadow-lg dark:border-slate-800/70 dark:bg-slate-900/70"
            >
              <h3 className="text-sm font-semibold uppercase tracking-[0.3em] text-indigo-500">
                {month}
              </h3>
              <ul className="mt-4 space-y-3">
                {items.map((item) => (
                  <li
                    key={item.id}
                    className="flex items-center justify-between rounded-xl bg-white/70 px-3 py-3 text-sm text-slate-600 shadow-sm transition hover:bg-indigo-500/10 hover:text-indigo-600 dark:bg-slate-900/60 dark:text-slate-300 dark:hover:bg-indigo-500/20 dark:hover:text-indigo-200"
                  >
                    <div>
                      <p className="font-semibold">
                        {item.person.givenNames} {item.person.surname}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        {item.type === 'birthday'
                          ? `Turning ${item.age ?? '—'}`
                          : 'Memorial'}
                      </p>
                    </div>
                    <button
                      onClick={() => onSelectPerson(item.person.id)}
                      className="rounded-full border border-indigo-200/60 px-3 py-1 text-xs font-semibold text-indigo-500 transition hover:bg-indigo-500 hover:text-white dark:border-indigo-500/50 dark:hover:border-indigo-400"
                    >
                      View
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      </div>
    </div>
  );
};

type SearchViewProps = {
  darkMode: boolean;
  people: Person[];
  query: string;
  onSelectPerson: (person: Person) => void;
};

const SearchView = ({ darkMode, people, query, onSelectPerson }: SearchViewProps) => (
  <div className="h-full overflow-auto px-8 py-10">
    <div className="mx-auto flex max-w-4xl flex-col gap-6">
      <header className="space-y-2">
        <p className="text-sm uppercase tracking-[0.35em] text-indigo-500">
          Search
        </p>
        <h2 className="text-3xl font-semibold text-slate-900 dark:text-slate-50">
          {query ? `Results for “${query}”` : 'Search the family tree'}
        </h2>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Search names, locations, occupations, and notes. Click any match to jump into the interactive tree.
        </p>
      </header>

      <section className="space-y-3">
        {people.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300/70 bg-white/70 p-6 text-sm text-slate-500 dark:border-slate-700 dark:bg-slate-900/70 dark:text-slate-400">
            {query
              ? 'No direct matches yet. Try a different spelling or add more relatives.'
              : 'Start typing above to search across the entire tree.'}
          </div>
        ) : (
          people.map((person) => (
            <button
              key={person.id}
              onClick={() => onSelectPerson(person)}
              className="flex w-full items-center gap-4 rounded-2xl border border-transparent bg-white/80 px-4 py-3 text-left shadow-sm transition hover:-translate-y-0.5 hover:border-indigo-300 hover:shadow-lg dark:bg-slate-900/70"
            >
              <div className="flex h-12 w-12 items-center justify-center rounded-full bg-gradient-to-br from-indigo-500 to-purple-500 text-lg text-white shadow">
                {person.givenNames.charAt(0)}
              </div>
              <div className="flex-1">
                <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">
                  {person.givenNames} {person.surname}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {[person.birthPlace, person.profession].filter(Boolean).join(' • ') || 'Details pending'}
                </p>
              </div>
              <span className="text-xs font-semibold uppercase tracking-[0.3em] text-indigo-500">
                View →
              </span>
            </button>
          ))
        )}
      </section>
    </div>
  </div>
);

type PersonDetailsPanelProps = {
  darkMode: boolean;
  person: Person;
  people: Person[];
  settings: TreeSettings;
  onClose: () => void;
  onEdit: () => void;
  onDelete: () => void;
};

const PersonDetailsPanel = ({
  darkMode,
  person,
  people,
  settings,
  onClose,
  onEdit,
  onDelete
}: PersonDetailsPanelProps) => {
  const peopleMap = useMemo(() => {
    const map = new Map<string, Person>();
    people.forEach((entry) => map.set(entry.id, entry));
    return map;
  }, [people]);

  const parents = (person.parents ?? [])
    .map((id) => peopleMap.get(id))
    .filter((entry): entry is Person => Boolean(entry));
  const children = (person.children ?? [])
    .map((id) => peopleMap.get(id))
    .filter((entry): entry is Person => Boolean(entry));
  const partners = (person.partners ?? [])
    .map((link) => ({
      link,
      person: peopleMap.get(link.personId)
    }))
    .filter((entry): entry is { link: PartnerLink; person: Person } => Boolean(entry.person));

  return (
    <aside className="fixed top-0 right-0 z-[140] flex h-full w-full max-w-sm flex-col border-l border-slate-200/70 bg-white/95 shadow-2xl shadow-slate-900/10 backdrop-blur-md dark:border-slate-800/70 dark:bg-slate-900/90">
      <div className="flex items-center justify-between border-b border-slate-200/70 px-5 py-4 dark:border-slate-800/70">
        <div>
          <p className="text-sm uppercase tracking-[0.4em] text-indigo-500">Profile</p>
          <h3 className="text-lg font-semibold text-slate-900 dark:text-slate-50">
            {person.givenNames} {person.surname}
          </h3>
        </div>
        <button
          onClick={onClose}
          className="flex h-9 w-9 items-center justify-center rounded-full border border-slate-200/60 text-lg transition hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
        >
          ×
        </button>
      </div>

      <div className="flex-1 overflow-auto px-5 py-6 space-y-6">
        <section className="flex items-center gap-4">
          <div className="flex h-16 w-16 items-center justify-center rounded-full bg-gradient-to-br from-indigo-500 to-purple-500 text-2xl text-white shadow-lg">
            {person.photo ? (
              <img
                src={person.photo}
                alt={person.givenNames}
                className="h-16 w-16 rounded-full object-cover"
              />
            ) : (
              <span>{person.givenNames.charAt(0)}</span>
            )}
          </div>
          <div>
            <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">{person.title}</p>
            {person.profession && (
              <p className="text-xs text-slate-500 dark:text-slate-400">{person.profession}</p>
            )}
            {person.company && (
              <p className="text-xs text-slate-500 dark:text-slate-400">{person.company}</p>
            )}
          </div>
        </section>

        <section>
          <h4 className="text-xs uppercase tracking-[0.3em] text-indigo-500">Life</h4>
          <div className="mt-3 space-y-2 text-sm text-slate-600 dark:text-slate-300">
            <p>
              <span className="font-semibold text-slate-800 dark:text-slate-100">Born:</span>{' '}
              {person.birthDate ? formatDate(person.birthDate) : 'Unknown'}
              {person.birthPlace && ` in ${person.birthPlace}`}
            </p>
            {person.deathDate && (
              <p>
                <span className="font-semibold text-slate-800 dark:text-slate-100">Died:</span>{' '}
                {formatDate(person.deathDate)}
                {person.deathPlace && ` in ${person.deathPlace}`}
              </p>
            )}
            {person.biography && (
              <p className="text-sm leading-relaxed text-slate-500 dark:text-slate-400">
                {person.biography}
              </p>
            )}
          </div>
        </section>

        {settings.showContact && (person.email || person.phone || person.address) && (
          <section>
            <h4 className="text-xs uppercase tracking-[0.3em] text-indigo-500">Contact</h4>
            <div className="mt-3 space-y-2 text-sm text-slate-600 dark:text-slate-300">
              {person.email && (
                <p>
                  <span className="font-semibold text-slate-800 dark:text-slate-100">Email:</span>{' '}
                  {person.email}
                </p>
              )}
              {person.phone && (
                <p>
                  <span className="font-semibold text-slate-800 dark:text-slate-100">Phone:</span>{' '}
                  {person.phone}
                </p>
              )}
              {person.address && (
                <p>
                  <span className="font-semibold text-slate-800 dark:text-slate-100">Address:</span>{' '}
                  {person.address}
                </p>
              )}
            </div>
          </section>
        )}

        <section>
          <h4 className="text-xs uppercase tracking-[0.3em] text-indigo-500">Family</h4>
          <div className="mt-3 space-y-3 text-sm text-slate-600 dark:text-slate-300">
            <div>
              <p className="font-semibold text-slate-800 dark:text-slate-100">Parents</p>
              <div className="mt-1 flex flex-wrap gap-2">
                {parents.length
                  ? parents.map((entry) => (
                      <span
                        key={entry.id}
                        className="rounded-full bg-indigo-500/10 px-3 py-1 text-xs font-semibold text-indigo-600 dark:text-indigo-300"
                      >
                        {entry.givenNames}
                      </span>
                    ))
                  : '—'}
              </div>
            </div>
            <div>
              <p className="font-semibold text-slate-800 dark:text-slate-100">Partners</p>
              <div className="mt-1 flex flex-col gap-1">
                {partners.length
                  ? partners.map(({ person: partner, link }) => (
                      <div key={partner.id} className="text-xs text-slate-500 dark:text-slate-400">
                        <span className="font-semibold text-slate-700 dark:text-slate-200">
                          {partner.givenNames} {partner.surname}
                        </span>{' '}
                        ({link.type})
                      </div>
                    ))
                  : '—'}
              </div>
            </div>
            <div>
              <p className="font-semibold text-slate-800 dark:text-slate-100">Children</p>
              <div className="mt-1 flex flex-wrap gap-2">
                {children.length
                  ? children.map((entry) => (
                      <span
                        key={entry.id}
                        className="rounded-full bg-emerald-500/10 px-3 py-1 text-xs font-semibold text-emerald-600 dark:text-emerald-300"
                      >
                        {entry.givenNames}
                      </span>
                    ))
                  : '—'}
              </div>
            </div>
          </div>
        </section>
      </div>

      <div className="border-t border-slate-200/70 bg-white/80 px-5 py-4 dark:border-slate-800/70 dark:bg-slate-900/80">
        <div className="flex gap-3">
          <button
            onClick={onEdit}
            className="flex-1 rounded-full bg-indigo-500 px-4 py-2 text-sm font-semibold text-white shadow transition hover:bg-indigo-600"
          >
            Edit
          </button>
          <button
            onClick={onDelete}
            className="flex-1 rounded-full border border-rose-200 bg-rose-50 px-4 py-2 text-sm font-semibold text-rose-600 transition hover:bg-rose-100 dark:border-rose-500/60 dark:bg-rose-500/20 dark:text-rose-200"
          >
            Delete
          </button>
        </div>
      </div>
    </aside>
  );
};

type PersonFormProps = {
  darkMode: boolean;
  person?: Person;
  people: Person[];
  onSave: (person: Person) => void;
  onCancel: () => void;
};

const PersonForm = ({ darkMode, person, people, onSave, onCancel }: PersonFormProps) => {
  const initial = useMemo(() => (person ? deepClone(person) : createEmptyPerson()), [person]);
  const [formData, setFormData] = useState<Person>(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [tab, setTab] = useState<'profile' | 'relationships' | 'notes'>('profile');

  useEffect(() => {
    setFormData(initial);
  }, [initial]);

  const handleInput =
    (field: keyof Person) => (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      const value = event.target.value;
      setFormData((prev) => ({ ...prev, [field]: value }));
    };

  const handleSelect =
    (field: keyof Person) => (event: ChangeEvent<HTMLSelectElement>) => {
      const value = event.target.value;
      setFormData((prev) => ({ ...prev, [field]: value }));
    };

  const handleMultiSelect =
    (field: 'parents' | 'children' | 'siblings') =>
    (event: ChangeEvent<HTMLSelectElement>) => {
      const options = Array.from(event.target.selectedOptions).map((option) => option.value);
      setFormData((prev) => ({ ...prev, [field]: options }));
    };

  const handlePartnerChange = <Key extends keyof PartnerLink>(
    index: number,
    key: Key,
    value: PartnerLink[Key]
  ) => {
    setFormData((prev) => {
      const partners = [...prev.partners];
      partners[index] = { ...partners[index], [key]: value };
      return { ...prev, partners };
    });
  };

  const addPartner = () => {
    setFormData((prev) => ({
      ...prev,
      partners: [
        ...prev.partners,
        {
          personId: '',
          type: 'relationship',
          marriageDate: '',
          divorceDate: '',
          notes: ''
        }
      ]
    }));
  };

  const removePartner = (index: number) => {
    setFormData((prev) => ({
      ...prev,
      partners: prev.partners.filter((_, i) => i !== index)
    }));
  };

  const handlePhotoUpload = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (file.size > 6 * 1024 * 1024) {
      setErrors((prev) => ({ ...prev, photo: 'Image must be under 6 MB' }));
      return;
    }
    const reader = new FileReader();
    reader.onload = (loadEvent) => {
      const result = loadEvent.target?.result;
      if (typeof result === 'string') {
        setFormData((prev) => ({ ...prev, photo: result }));
      }
    };
    reader.readAsDataURL(file);
  };

  const validate = () => {
    const nextErrors: Record<string, string> = {};
    if (!formData.givenNames.trim()) {
      nextErrors.givenNames = 'Given names are required';
    }
    if (!formData.surname.trim()) {
      nextErrors.surname = 'Surname is required';
    }
    if (formData.birthDate && formData.deathDate) {
      if (new Date(formData.deathDate) < new Date(formData.birthDate)) {
        nextErrors.deathDate = 'Death date cannot precede birth date';
      }
    }
    setErrors(nextErrors);
    return Object.keys(nextErrors).length === 0;
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!validate()) return;
    onSave({
      ...formData,
      parents: Array.from(new Set(formData.parents)),
      children: Array.from(new Set(formData.children)),
      siblings: Array.from(new Set(formData.siblings)),
      partners: formData.partners.filter((partner) => partner.personId)
    });
  };

  const otherPeopleOptions = people.filter((entry) => entry.id !== formData.id);

  return (
    <div className="fixed inset-0 z-[180] flex items-center justify-center bg-slate-900/50 px-4 py-10 backdrop-blur-sm">
      <form
        onSubmit={handleSubmit}
        className={cn(
          'flex w-full max-w-4xl flex-col overflow-hidden rounded-3xl border border-slate-200/70 bg-white/95 shadow-2xl shadow-indigo-500/10 backdrop-blur-xl dark:border-slate-700/70 dark:bg-slate-900/95',
          'max-h-[90vh]'
        )}
      >
        <header className="flex items-center justify-between border-b border-slate-200/60 px-6 py-4 dark:border-slate-800/60">
          <div>
            <p className="text-xs uppercase tracking-[0.4em] text-indigo-500">
              {person ? 'Edit relative' : 'Add new relative'}
            </p>
            <h3 className="text-xl font-semibold text-slate-900 dark:text-white">
              {person ? `${person.givenNames} ${person.surname}` : 'New family member'}
            </h3>
          </div>
          <button
            type="button"
            onClick={onCancel}
            className="flex h-10 w-10 items-center justify-center rounded-full border border-slate-200/70 text-lg transition hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
          >
            ×
          </button>
        </header>

        <nav className="flex gap-2 border-b border-slate-200/60 px-6 py-3 text-xs font-semibold uppercase tracking-[0.3em] text-slate-500 dark:border-slate-800/60 dark:text-slate-400">
          {[
            { id: 'profile', label: 'Profile' },
            { id: 'relationships', label: 'Relationships' },
            { id: 'notes', label: 'Notes' }
          ].map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id as typeof tab)}
              className={cn(
                'rounded-full px-4 py-2 transition',
                tab === item.id
                  ? 'bg-indigo-500 text-white shadow'
                  : 'border border-transparent hover:border-indigo-200 hover:text-indigo-500 dark:hover:text-indigo-300'
              )}
            >
              {item.label}
            </button>
          ))}
        </nav>

        <div className="scrollbar-thin flex-1 overflow-y-auto px-6 py-6">
          {tab === 'profile' && (
            <div className="space-y-6">
              <div className="grid gap-4 md:grid-cols-2">
                <label className="space-y-1 text-sm">
                  <span className="font-semibold text-slate-700 dark:text-slate-200">
                    Given names*
                  </span>
                  <input
                    value={formData.givenNames}
                    onChange={handleInput('givenNames')}
                    className={cn(
                      'w-full rounded-xl border px-4 py-2 text-sm shadow-sm transition focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/40',
                      errors.givenNames && 'border-rose-400',
                      darkMode
                        ? 'border-slate-700 bg-slate-900/70 text-slate-200'
                        : 'border-slate-200 bg-white text-slate-800'
                    )}
                  />
                  {errors.givenNames && (
                    <span className="text-xs text-rose-500">{errors.givenNames}</span>
                  )}
                </label>

                <label className="space-y-1 text-sm">
                  <span className="font-semibold text-slate-700 dark:text-slate-200">
                    Surname*
                  </span>
                  <input
                    value={formData.surname}
                    onChange={handleInput('surname')}
                    className={cn(
                      'w-full rounded-xl border px-4 py-2 text-sm shadow-sm transition focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/40',
                      errors.surname && 'border-rose-400',
                      darkMode
                        ? 'border-slate-700 bg-slate-900/70 text-slate-200'
                        : 'border-slate-200 bg-white text-slate-800'
                    )}
                  />
                  {errors.surname && <span className="text-xs text-rose-500">{errors.surname}</span>}
                </label>

                <label className="space-y-1 text-sm">
                  <span className="font-semibold text-slate-700 dark:text-slate-200">
                    Nickname
                  </span>
                  <input
                    value={formData.nickname ?? ''}
                    onChange={handleInput('nickname')}
                    className={cn(
                      'w-full rounded-xl border px-4 py-2 text-sm shadow-sm transition focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/40',
                      darkMode
                        ? 'border-slate-700 bg-slate-900/70 text-slate-200'
                        : 'border-slate-200 bg-white text-slate-800'
                    )}
                  />
                </label>

                <label className="space-y-1 text-sm">
                  <span className="font-semibold text-slate-700 dark:text-slate-200">
                    Gender
                  </span>
                  <select
                    value={formData.gender}
                    onChange={handleSelect('gender')}
                    className={cn(
                      'w-full rounded-xl border px-4 py-2 text-sm shadow-sm transition focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/40',
                      darkMode
                        ? 'border-slate-700 bg-slate-900/70 text-slate-200'
                        : 'border-slate-200 bg-white text-slate-800'
                    )}
                  >
                    <option value="male">Male</option>
                    <option value="female">Female</option>
                    <option value="other">Other / prefer not to say</option>
                  </select>
                </label>
              </div>

              <div className="grid gap-4 md:grid-cols-2">
                <label className="space-y-1 text-sm">
                  <span className="font-semibold text-slate-700 dark:text-slate-200">Birth date</span>
                  <input
                    type="date"
                    value={formData.birthDate ?? ''}
                    onChange={handleInput('birthDate')}
                    className={cn(
                      'w-full rounded-xl border px-4 py-2 text-sm shadow-sm transition focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/40',
                      darkMode
                        ? 'border-slate-700 bg-slate-900/70 text-slate-200'
                        : 'border-slate-200 bg-white text-slate-800'
                    )}
                  />
                </label>

                <label className="space-y-1 text-sm">
                  <span className="font-semibold text-slate-700 dark:text-slate-200">Birth place</span>
                  <input
                    value={formData.birthPlace ?? ''}
                    onChange={handleInput('birthPlace')}
                    className={cn(
                      'w-full rounded-xl border px-4 py-2 text-sm shadow-sm transition focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/40',
                      darkMode
                        ? 'border-slate-700 bg-slate-900/70 text-slate-200'
                        : 'border-slate-200 bg-white text-slate-800'
                    )}
                  />
                </label>

                <label className="space-y-1 text-sm">
                  <span className="font-semibold text-slate-700 dark:text-slate-200">Death date</span>
                  <input
                    type="date"
                    value={formData.deathDate ?? ''}
                    onChange={handleInput('deathDate')}
                    className={cn(
                      'w-full rounded-xl border px-4 py-2 text-sm shadow-sm transition focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/40',
                      errors.deathDate && 'border-rose-400',
                      darkMode
                        ? 'border-slate-700 bg-slate-900/70 text-slate-200'
                        : 'border-slate-200 bg-white text-slate-800'
                    )}
                  />
                  {errors.deathDate && <span className="text-xs text-rose-500">{errors.deathDate}</span>}
                </label>

                <label className="space-y-1 text-sm">
                  <span className="font-semibold text-slate-700 dark:text-slate-200">Death place</span>
                  <input
                    value={formData.deathPlace ?? ''}
                    onChange={handleInput('deathPlace')}
                    className={cn(
                      'w-full rounded-xl border px-4 py-2 text-sm shadow-sm transition focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/40',
                      darkMode
                        ? 'border-slate-700 bg-slate-900/70 text-slate-200'
                        : 'border-slate-200 bg-white text-slate-800'
                    )}
                  />
                </label>
              </div>

              <div className="grid gap-4 md:grid-cols-2">
                <label className="space-y-1 text-sm">
                  <span className="font-semibold text-slate-700 dark:text-slate-200">Profession</span>
                  <input
                    value={formData.profession ?? ''}
                    onChange={handleInput('profession')}
                    className={cn(
                      'w-full rounded-xl border px-4 py-2 text-sm shadow-sm transition focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/40',
                      darkMode
                        ? 'border-slate-700 bg-slate-900/70 text-slate-200'
                        : 'border-slate-200 bg-white text-slate-800'
                    )}
                  />
                </label>
                <label className="space-y-1 text-sm">
                  <span className="font-semibold text-slate-700 dark:text-slate-200">Company</span>
                  <input
                    value={formData.company ?? ''}
                    onChange={handleInput('company')}
                    className={cn(
                      'w-full rounded-xl border px-4 py-2 text-sm shadow-sm transition focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/40',
                      darkMode
                        ? 'border-slate-700 bg-slate-900/70 text-slate-200'
                        : 'border-slate-200 bg-white text-slate-800'
                    )}
                  />
                </label>
              </div>

              <div className="grid gap-4 md:grid-cols-2">
                <label className="space-y-1 text-sm">
                  <span className="font-semibold text-slate-700 dark:text-slate-200">Email</span>
                  <input
                    type="email"
                    value={formData.email ?? ''}
                    onChange={handleInput('email')}
                    className={cn(
                      'w-full rounded-xl border px-4 py-2 text-sm shadow-sm transition focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/40',
                      darkMode
                        ? 'border-slate-700 bg-slate-900/70 text-slate-200'
                        : 'border-slate-200 bg-white text-slate-800'
                    )}
                  />
                </label>
                <label className="space-y-1 text-sm">
                  <span className="font-semibold text-slate-700 dark:text-slate-200">Phone</span>
                  <input
                    value={formData.phone ?? ''}
                    onChange={handleInput('phone')}
                    className={cn(
                      'w-full rounded-xl border px-4 py-2 text-sm shadow-sm transition focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/40',
                      darkMode
                        ? 'border-slate-700 bg-slate-900/70 text-slate-200'
                        : 'border-slate-200 bg-white text-slate-800'
                    )}
                  />
                </label>
              </div>

              <label className="space-y-1 text-sm">
                <span className="font-semibold text-slate-700 dark:text-slate-200">Address</span>
                <textarea
                  rows={2}
                  value={formData.address ?? ''}
                  onChange={handleInput('address')}
                  className={cn(
                    'w-full rounded-xl border px-4 py-2 text-sm shadow-sm transition focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/40',
                    darkMode
                      ? 'border-slate-700 bg-slate-900/70 text-slate-200'
                      : 'border-slate-200 bg-white text-slate-800'
                  )}
                />
              </label>

              <div className="flex items-center gap-4">
                <div className="h-24 w-24 overflow-hidden rounded-2xl border border-slate-200/70 bg-slate-100 dark:border-slate-700 dark:bg-slate-800">
                  {formData.photo ? (
                    <img src={formData.photo} alt="Preview" className="h-full w-full object-cover" />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center text-3xl text-slate-400">
                      📷
                    </div>
                  )}
                </div>
                <div className="space-y-2 text-sm">
                  <label className="inline-flex cursor-pointer items-center gap-3 rounded-full bg-indigo-500 px-4 py-2 text-white shadow transition hover:bg-indigo-600">
                    Upload photo
                    <input type="file" accept="image/*" onChange={handlePhotoUpload} className="hidden" />
                  </label>
                  {formData.photo && (
                    <button
                      type="button"
                      onClick={() => setFormData((prev) => ({ ...prev, photo: '' }))}
                      className="block text-xs font-semibold text-rose-500"
                    >
                      Remove photo
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}

          {tab === 'relationships' && (
            <div className="space-y-6">
              <div className="grid gap-4 md:grid-cols-3">
                {(['parents', 'children', 'siblings'] as const).map((field) => (
                  <label key={field} className="space-y-2 text-sm">
                    <span className="font-semibold capitalize text-slate-700 dark:text-slate-200">
                      {field}
                    </span>
                    <select
                      multiple
                      value={formData[field]}
                      onChange={handleMultiSelect(field)}
                      className={cn(
                        'h-32 w-full rounded-2xl border px-3 py-2 text-sm shadow-sm transition focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/40',
                        darkMode
                          ? 'border-slate-700 bg-slate-900/70 text-slate-200'
                          : 'border-slate-200 bg-white text-slate-800'
                      )}
                    >
                      {otherPeopleOptions.map((option) => (
                        <option key={option.id} value={option.id}>
                          {formatPersonLabel(option)}
                        </option>
                      ))}
                    </select>
                  </label>
                ))}
              </div>

              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h4 className="text-sm font-semibold text-slate-700 dark:text-slate-200">
                    Partners
                  </h4>
                  <button
                    type="button"
                    onClick={addPartner}
                    className="rounded-full bg-indigo-500 px-3 py-1 text-xs font-semibold text-white transition hover:bg-indigo-600"
                  >
                    + Add partner
                  </button>
                </div>
                {formData.partners.length === 0 && (
                  <p className="text-sm text-slate-500 dark:text-slate-400">
                    Link partners to show marriage and partnership connections in the tree.
                  </p>
                )}
                <div className="space-y-3">
                  {formData.partners.map((partner, index) => (
                    <div
                      key={index}
                      className="rounded-2xl border border-slate-200/60 bg-white/80 p-4 shadow-sm dark:border-slate-800/70 dark:bg-slate-900/60"
                    >
                      <div className="grid gap-3 md:grid-cols-4">
                        <label className="space-y-1 text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400 md:col-span-2">
                          Person
                          <select
                            value={partner.personId}
                            onChange={(event) =>
                              handlePartnerChange(index, 'personId', event.target.value)
                            }
                            className={cn(
                              'w-full rounded-xl border px-3 py-2 text-sm shadow-sm',
                              darkMode
                                ? 'border-slate-700 bg-slate-900/70 text-slate-200'
                                : 'border-slate-200 bg-white text-slate-800'
                            )}
                          >
                            <option value="">Select person</option>
                            {otherPeopleOptions.map((option) => (
                              <option key={option.id} value={option.id}>
                                {formatPersonLabel(option)}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label className="space-y-1 text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                          Relationship
                          <select
                            value={partner.type}
                            onChange={(event) =>
                              handlePartnerChange(index, 'type', event.target.value as PartnerLink['type'])
                            }
                            className={cn(
                              'w-full rounded-xl border px-3 py-2 text-sm shadow-sm',
                              darkMode
                                ? 'border-slate-700 bg-slate-900/70 text-slate-200'
                                : 'border-slate-200 bg-white text-slate-800'
                            )}
                          >
                            <option value="married">Married</option>
                            <option value="relationship">Relationship</option>
                            <option value="engaged">Engaged</option>
                            <option value="separated">Separated</option>
                            <option value="divorced">Divorced</option>
                            <option value="widowed">Widowed</option>
                            <option value="annulled">Annulled</option>
                            <option value="other">Other</option>
                          </select>
                        </label>
                        <label className="space-y-1 text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                          Married on
                          <input
                            type="date"
                            value={partner.marriageDate ?? ''}
                            onChange={(event) => handlePartnerChange(index, 'marriageDate', event.target.value)}
                            className={cn(
                              'w-full rounded-xl border px-3 py-2 text-sm shadow-sm',
                              darkMode
                                ? 'border-slate-700 bg-slate-900/70 text-slate-200'
                                : 'border-slate-200 bg-white text-slate-800'
                            )}
                          />
                        </label>
                        <label className="space-y-1 text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                          Ended on
                          <input
                            type="date"
                            value={partner.divorceDate ?? ''}
                            onChange={(event) => handlePartnerChange(index, 'divorceDate', event.target.value)}
                            className={cn(
                              'w-full rounded-xl border px-3 py-2 text-sm shadow-sm',
                              darkMode
                                ? 'border-slate-700 bg-slate-900/70 text-slate-200'
                                : 'border-slate-200 bg-white text-slate-800'
                            )}
                          />
                        </label>
                      </div>
                      <label className="mt-3 block text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                        Notes
                        <textarea
                          value={partner.notes ?? ''}
                          onChange={(event) => handlePartnerChange(index, 'notes', event.target.value)}
                          rows={2}
                          className={cn(
                            'mt-1 w-full rounded-xl border px-3 py-2 text-sm shadow-sm',
                            darkMode
                              ? 'border-slate-700 bg-slate-900/70 text-slate-200'
                              : 'border-slate-200 bg-white text-slate-800'
                          )}
                        />
                      </label>
                      <button
                        type="button"
                        onClick={() => removePartner(index)}
                        className="mt-2 text-xs font-semibold text-rose-500"
                      >
                        Remove partner
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {tab === 'notes' && (
            <div className="grid gap-4 md:grid-cols-2">
              <label className="space-y-1 text-sm">
                <span className="font-semibold text-slate-700 dark:text-slate-200">Biography</span>
                <textarea
                  rows={6}
                  value={formData.biography ?? ''}
                  onChange={handleInput('biography')}
                  className={cn(
                    'w-full rounded-2xl border px-4 py-3 text-sm shadow-sm transition focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/40',
                    darkMode
                      ? 'border-slate-700 bg-slate-900/70 text-slate-200'
                      : 'border-slate-200 bg-white text-slate-800'
                  )}
                />
              </label>
              <label className="space-y-1 text-sm">
                <span className="font-semibold text-slate-700 dark:text-slate-200">Private notes</span>
                <textarea
                  rows={6}
                  value={formData.notes ?? ''}
                  onChange={handleInput('notes')}
                  className={cn(
                    'w-full rounded-2xl border px-4 py-3 text-sm shadow-sm transition focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/40',
                    darkMode
                      ? 'border-slate-700 bg-slate-900/70 text-slate-200'
                      : 'border-slate-200 bg-white text-slate-800'
                  )}
                />
              </label>
            </div>
          )}
        </div>

        <footer className="flex items-center justify-between border-t border-slate-200/60 px-6 py-4 dark:border-slate-800/60">
          <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            <input
              type="checkbox"
              id="privateInfo"
              checked={formData.privateInfo ?? false}
              onChange={(event) =>
                setFormData((prev) => ({ ...prev, privateInfo: event.target.checked }))
              }
              className="h-4 w-4 rounded border-slate-300 text-indigo-500 focus:ring-indigo-500"
            />
            <label htmlFor="privateInfo">Mark as private (excluded from exports)</label>
          </div>
          <div className="flex gap-3">
            <button
              type="button"
              onClick={onCancel}
              className="rounded-full border border-slate-200 px-5 py-2 text-sm font-semibold text-slate-600 transition hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-full bg-gradient-to-r from-indigo-500 via-indigo-600 to-purple-600 px-6 py-2 text-sm font-semibold text-white shadow-lg shadow-indigo-500/30 transition hover:from-indigo-600 hover:to-purple-700"
            >
              {person ? 'Update person' : 'Add person'}
            </button>
          </div>
        </footer>
      </form>
    </div>
  );
};

type SettingsModalProps = {
  darkMode: boolean;
  settings: TreeSettings;
  onUpdate: Dispatch<React.SetStateAction<TreeSettings>>;
  onClose: () => void;
  onReset: () => void;
  onToggleDarkMode: () => void;
  onResetView: () => void;
};

const SettingsModal = ({
  darkMode,
  settings,
  onUpdate,
  onClose,
  onReset,
  onToggleDarkMode,
  onResetView
}: SettingsModalProps) => {
  const handleToggle =
    (key: keyof TreeSettings) => (event: ChangeEvent<HTMLInputElement>) => {
      const checked = event.target.checked;
      onUpdate((prev) => ({ ...prev, [key]: checked }));
    };

  const handleNumber =
    (key: keyof TreeSettings) => (event: ChangeEvent<HTMLInputElement>) => {
      const value = Number(event.target.value);
      onUpdate((prev) => ({ ...prev, [key]: value }));
    };

  const handleSelect =
    (key: keyof TreeSettings) => (event: ChangeEvent<HTMLSelectElement>) => {
      const value = event.target.value as TreeSettings[typeof key];
      onUpdate((prev) => ({ ...prev, [key]: value }));
    };

  const handleColor =
    (key: keyof TreeSettings) => (event: ChangeEvent<HTMLInputElement>) => {
      const value = event.target.value;
      onUpdate((prev) => ({ ...prev, [key]: value }));
    };

  return (
    <div className="fixed inset-0 z-[200] flex items-center justify-center bg-slate-900/50 px-4 py-10 backdrop-blur">
      <div className="flex w-full max-w-5xl flex-col overflow-hidden rounded-3xl border border-slate-200/60 bg-white/95 shadow-2xl shadow-indigo-500/20 backdrop-blur-xl dark:border-slate-700/70 dark:bg-slate-900/95">
        <header className="flex items-center justify-between border-b border-slate-200/60 px-6 py-4 dark:border-slate-800/60">
          <div>
            <p className="text-xs uppercase tracking-[0.4em] text-indigo-500">Settings</p>
            <h3 className="text-xl font-semibold text-slate-900 dark:text-white">
              Tailor your visual experience
            </h3>
          </div>
          <button
            onClick={onClose}
            className="flex h-10 w-10 items-center justify-center rounded-full border border-slate-200/70 text-lg transition hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
          >
            ×
          </button>
        </header>

        <div className="grid max-h-[70vh] grid-cols-1 overflow-y-auto md:grid-cols-[320px_1fr]">
          <aside className="border-b border-slate-200/60 bg-slate-50/80 px-6 py-6 text-sm text-slate-600 dark:border-slate-800/60 dark:bg-slate-900/80 dark:text-slate-300 md:border-b-0 md:border-r">
            <div className="space-y-4">
              <button
                onClick={onToggleDarkMode}
                className="flex w-full items-center justify-between rounded-2xl border border-slate-200/70 bg-white/80 px-4 py-3 text-sm font-semibold text-slate-700 shadow-sm transition hover:border-indigo-300 hover:text-indigo-500 dark:border-slate-700 dark:bg-slate-900/70 dark:text-slate-200 dark:hover:text-indigo-200"
              >
                Toggle dark mode
                <span>{darkMode ? '🌙' : '☀️'}</span>
              </button>
              <button
                onClick={onResetView}
                className="flex w-full items-center justify-between rounded-2xl border border-slate-200/70 bg-white/80 px-4 py-3 text-sm font-semibold text-slate-700 shadow-sm transition hover:border-indigo-300 hover:text-indigo-500 dark:border-slate-700 dark:bg-slate-900/70 dark:text-slate-200 dark:hover:text-indigo-200"
              >
                Reset pan & zoom
                <span>↺</span>
              </button>
              <button
                onClick={onReset}
                className="flex w-full items-center justify-between rounded-2xl border border-rose-200 bg-rose-50/80 px-4 py-3 text-sm font-semibold text-rose-500 transition hover:bg-rose-100 dark:border-rose-500/60 dark:bg-rose-500/10 dark:text-rose-200"
              >
                Restore defaults
                <span>⟲</span>
              </button>
            </div>

            <div className="mt-8 space-y-4 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
              <p>
                Adjust visual density, animations, and colors to match how you want the tree to feel.
              </p>
              <p>
                Large trees perform best with animations disabled, compact cards enabled, and grid backdrop turned off.
              </p>
            </div>
          </aside>

          <section className="scrollbar-thin space-y-6 px-6 py-6 text-sm text-slate-600 dark:text-slate-300">
            <article className="rounded-2xl border border-slate-200/60 bg-white/80 p-5 shadow-sm dark:border-slate-800/60 dark:bg-slate-900/70">
              <h4 className="text-xs font-semibold uppercase tracking-[0.3em] text-indigo-500">
                Layout
              </h4>
              <div className="mt-4 grid gap-4 md:grid-cols-2">
                <label className="space-y-1">
                  <span className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                    Tree layout
                  </span>
                  <select
                    value={settings.treeLayout}
                    onChange={handleSelect('treeLayout')}
                    className={cn(
                      'w-full rounded-xl border px-3 py-2 text-sm shadow-sm',
                      darkMode
                        ? 'border-slate-700 bg-slate-900/70 text-slate-200'
                        : 'border-slate-200 bg-white text-slate-800'
                    )}
                  >
                    <option value="hierarchical">Hierarchical</option>
                    <option value="radial">Radial</option>
                    <option value="grid">Compact grid</option>
                  </select>
                </label>

                <label className="space-y-1">
                  <span className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                    Connection style
                  </span>
                  <select
                    value={settings.connectionStyle}
                    onChange={handleSelect('connectionStyle')}
                    className={cn(
                      'w-full rounded-xl border px-3 py-2 text-sm shadow-sm',
                      darkMode
                        ? 'border-slate-700 bg-slate-900/70 text-slate-200'
                        : 'border-slate-200 bg-white text-slate-800'
                    )}
                  >
                    <option value="curved">Curved</option>
                    <option value="straight">Straight</option>
                    <option value="orthogonal">Orthogonal</option>
                  </select>
                </label>

                <label className="space-y-1">
                  <span className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                    Node shape
                  </span>
                  <select
                    value={settings.nodeShape}
                    onChange={handleSelect('nodeShape')}
                    className={cn(
                      'w-full rounded-xl border px-3 py-2 text-sm shadow-sm',
                      darkMode
                        ? 'border-slate-700 bg-slate-900/70 text-slate-200'
                        : 'border-slate-200 bg-white text-slate-800'
                    )}
                  >
                    <option value="rounded">Rounded corners</option>
                    <option value="pill">Pill</option>
                    <option value="soft">Soft radius</option>
                  </select>
                </label>

                <label className="space-y-1">
                  <span className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                    Node width: {settings.boxWidth}px
                  </span>
                  <input
                    type="range"
                    min={160}
                    max={320}
                    value={settings.boxWidth}
                    onChange={handleNumber('boxWidth')}
                    className="w-full accent-indigo-500"
                  />
                </label>

                <label className="space-y-1">
                  <span className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                    Node height: {settings.boxHeight}px
                  </span>
                  <input
                    type="range"
                    min={100}
                    max={200}
                    value={settings.boxHeight}
                    onChange={handleNumber('boxHeight')}
                    className="w-full accent-indigo-500"
                  />
                </label>

                <label className="space-y-1">
                  <span className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                    Font size: {settings.fontSize}px
                  </span>
                  <input
                    type="range"
                    min={10}
                    max={18}
                    value={settings.fontSize}
                    onChange={handleNumber('fontSize')}
                    className="w-full accent-indigo-500"
                  />
                </label>

                <label className="space-y-1">
                  <span className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                    Node spacing: {settings.nodeSpacing}px
                  </span>
                  <input
                    type="range"
                    min={40}
                    max={160}
                    value={settings.nodeSpacing}
                    onChange={handleNumber('nodeSpacing')}
                    className="w-full accent-indigo-500"
                  />
                </label>

                <label className="space-y-1">
                  <span className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                    Level spacing: {settings.levelSpacing}px
                  </span>
                  <input
                    type="range"
                    min={100}
                    max={220}
                    value={settings.levelSpacing}
                    onChange={handleNumber('levelSpacing')}
                    className="w-full accent-indigo-500"
                  />
                </label>
              </div>
            </article>

            <article className="rounded-2xl border border-slate-200/60 bg-white/80 p-5 shadow-sm dark:border-slate-800/60 dark:bg-slate-900/70">
              <h4 className="text-xs font-semibold uppercase tracking-[0.3em] text-indigo-500">
                Appearance
              </h4>
              <div className="mt-4 grid gap-4 md:grid-cols-3">
                {[
                  { key: 'accentColor', label: 'Accent' },
                  { key: 'highlightColor', label: 'Highlight' },
                  { key: 'connectionColor', label: 'Connections' },
                  { key: 'maleColor', label: 'Male cards' },
                  { key: 'femaleColor', label: 'Female cards' },
                  { key: 'otherColor', label: 'Non-binary cards' },
                  { key: 'backgroundColor', label: 'Canvas background' },
                  { key: 'textColor', label: 'Node text' }
                ].map((field) => (
                  <label
                    key={field.key}
                    className="flex items-center justify-between rounded-2xl border border-slate-200/60 bg-white/70 px-3 py-2 text-xs font-semibold uppercase tracking-wide text-slate-500 dark:border-slate-700 dark:bg-slate-900/70 dark:text-slate-300"
                  >
                    <span>{field.label}</span>
                    <input
                      type="color"
                      value={settings[field.key as keyof TreeSettings] as string}
                      onChange={handleColor(field.key as keyof TreeSettings)}
                      className="h-8 w-12 rounded border border-slate-200/60 bg-transparent p-0"
                    />
                  </label>
                ))}
              </div>
            </article>

            <article className="rounded-2xl border border-slate-200/60 bg-white/80 p-5 shadow-sm dark:border-slate-800/60 dark:bg-slate-900/70">
              <h4 className="text-xs font-semibold uppercase tracking-[0.3em] text-indigo-500">
                Toggles
              </h4>
              <div className="mt-4 grid gap-3 md:grid-cols-2">
                {[
                  { key: 'showPhotos', label: 'Show photos' },
                  { key: 'showNicknames', label: 'Show nicknames' },
                  { key: 'showBirthDates', label: 'Show birth dates' },
                  { key: 'showDeathDates', label: 'Show death dates' },
                  { key: 'showAge', label: 'Show ages' },
                  { key: 'showOccupation', label: 'Show occupations' },
                  { key: 'showContact', label: 'Contact info' },
                  { key: 'showRelationshipLabels', label: 'Relationship labels' },
                  { key: 'showMiniMap', label: 'Mini map' },
                  { key: 'showGridBackdrop', label: 'Grid backdrop' },
                  { key: 'compactCards', label: 'Compact mode' },
                  { key: 'enableAnimations', label: 'Enable animations' },
                  { key: 'enableDepthShadows', label: 'Depth shadows' },
                  { key: 'enableHoverGlow', label: 'Hover glow' },
                  { key: 'autoCenterSelected', label: 'Auto center selection' }
                ].map((toggle) => (
                  <label
                    key={toggle.key}
                    className="flex items-center justify-between rounded-2xl border border-slate-200/60 bg-white/70 px-3 py-2 text-xs font-semibold uppercase tracking-wide text-slate-500 dark:border-slate-700 dark:bg-slate-900/70 dark:text-slate-300"
                  >
                    <span>{toggle.label}</span>
                    <input
                      type="checkbox"
                      checked={Boolean(settings[toggle.key as keyof TreeSettings])}
                      onChange={handleToggle(toggle.key as keyof TreeSettings)}
                      className="h-4 w-8 cursor-pointer rounded-full accent-indigo-500"
                    />
                  </label>
                ))}
              </div>
            </article>
          </section>
        </div>

        <footer className="flex items-center justify-end border-t border-slate-200/60 bg-white/90 px-6 py-4 dark:border-slate-800/60 dark:bg-slate-900/90">
          <button
            onClick={onClose}
            className="rounded-full bg-indigo-500 px-6 py-2 text-sm font-semibold text-white shadow transition hover:bg-indigo-600"
          >
            Close
          </button>
        </footer>
      </div>
    </div>
  );
};

const App = () => (
  <ToastProvider>
    <MainApp />
  </ToastProvider>
);

export default App;
