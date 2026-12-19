import type { calendar_v3 } from '@googleapis/calendar';
import type { Event } from '../entities/Event.js';

const codeTypes = [
  ['accessCode', 'ACCESS_CODE'],
  ['passcode', 'PASSCODE'],
  ['password', 'PASSWORD'],
  ['meetingCode', 'MEETING_CODE'],
  ['pin', 'PIN'],
] as const;

function codes(point: calendar_v3.Schema$EntryPoint) {
  const values = codeTypes.flatMap(([key, codeType]) => {
    const value = point[key];
    return value == null ? [] : [{ codeType, value }];
  });
  return values.length ? values : undefined;
}

export function projectConference(event: calendar_v3.Schema$Event): Event['conferenceData'] {
  const data = event.conferenceData;
  if (!data && !event.hangoutLink) return undefined;
  const points = data?.entryPoints ?? [];
  function entry(type: string, fallback?: string | null) {
    const point = points.find((p) => p.entryPointType === type);
    if (!point && !fallback) return undefined;
    return { uri: point?.uri ?? fallback ?? undefined, codes: point ? codes(point) : undefined };
  }
  const phones = points
    .filter((p) => p.entryPointType === 'phone')
    .map((point) => ({
      phoneNumber: point.uri?.replace(/^tel:/i, '').split(';')[0],
      codes: codes(point),
      regionCode: point.regionCode ?? undefined,
      isTollNumber: point.entryPointFeatures?.includes('toll')
        ? true
        : point.entryPointFeatures?.includes('tollFree')
          ? false
          : undefined,
    }));
  return {
    solutionName: data?.conferenceSolution?.name ?? undefined,
    joiningNotesText: data?.notes ?? undefined,
    videoEntryPoint: entry('video', event.hangoutLink),
    phoneEntryPoints: phones.length ? phones : undefined,
    sipEntryPoint: entry('sip'),
    moreDetailsEntryPoint: entry('more'),
  };
}
