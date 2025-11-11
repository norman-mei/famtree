import type { LifeEvent, Person } from './types';

export const ZOOM_MIN = 0.3;
export const ZOOM_MAX = 3;
export const ZOOM_STEP = 0.1;

export const deepClone = <T>(value: T): T => JSON.parse(JSON.stringify(value));

export const formatDate = (value?: string) => {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'long',
    day: 'numeric'
  });
};

export const calculateAge = (birthDate?: string, deathDate?: string | null) => {
  if (!birthDate) return null;
  const start = new Date(birthDate);
  const end = deathDate ? new Date(deathDate) : new Date();
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return null;
  const diff = end.getTime() - start.getTime();
  const age = Math.floor(diff / (365.25 * 24 * 60 * 60 * 1000));
  return age >= 0 ? age : null;
};

export const generateId = (prefix: string) =>
  `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;

export const sortChronologically = <T extends { date?: string }>(events: T[]) =>
  [...events].sort((a, b) => {
    const aTime = a.date ? new Date(a.date).getTime() : Number.POSITIVE_INFINITY;
    const bTime = b.date ? new Date(b.date).getTime() : Number.POSITIVE_INFINITY;
    return aTime - bTime;
  });

export const collectPersonEvents = (people: Person[]): LifeEvent[] => {
  const timeline: LifeEvent[] = [];

  people.forEach((person) => {
    if (person.birthDate) {
      timeline.push({
        id: generateId('event'),
        title: `Birth of ${person.givenNames}`,
        date: person.birthDate,
        description: `Born in ${person.birthPlace ?? 'unknown location'}`,
        type: 'birth',
        icon: '🎉',
        relatedPersonIds: [person.id]
      });
    }
    if (person.deathDate) {
      timeline.push({
        id: generateId('event'),
        title: `Passing of ${person.givenNames}`,
        date: person.deathDate,
        description: `Passed away in ${person.deathPlace ?? 'unknown location'}`,
        type: 'death',
        icon: '🕯️',
        relatedPersonIds: [person.id]
      });
    }
    person.partners?.forEach((partnerLink) => {
      if (partnerLink.marriageDate) {
        timeline.push({
          id: generateId('event'),
          title: `Union of ${person.givenNames}`,
          date: partnerLink.marriageDate,
          description: `Partnership recorded as ${partnerLink.type}`,
          type: 'marriage',
          icon: '💍',
          relatedPersonIds: [person.id, partnerLink.personId]
        });
      }
      if (partnerLink.divorceDate) {
        timeline.push({
          id: generateId('event'),
          title: `Separation`,
          date: partnerLink.divorceDate,
          description: `Relationship status changed to ${partnerLink.type}`,
          type: 'separation',
          icon: '💔',
          relatedPersonIds: [person.id, partnerLink.personId]
        });
      }
    });
    person.events?.forEach((event) => {
      timeline.push({
        ...event,
        id: event.id ?? generateId('event'),
        relatedPersonIds: event.relatedPersonIds ?? [person.id]
      });
    });
  });

  return sortChronologically(timeline);
};
