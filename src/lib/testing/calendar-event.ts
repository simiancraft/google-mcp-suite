import type { calendar_v3 } from '@googleapis/calendar';
import type { Event } from '../../calendar/entities/Event.js';

const officeLocation = {
  buildingId: 'A',
  floorId: '2',
  floorSectionId: 'East',
  deskId: '3',
  label: 'HQ',
};

export const eventCases: { name: string; data: calendar_v3.Schema$Event; expected: Event }[] = [
  {
    name: 'rich',
    data: {
      id: 'E1',
      eventType: 'workingLocation',
      workingLocationProperties: { type: 'officeLocation', officeLocation },
      conferenceData: {
        conferenceSolution: { name: 'Meet' },
        notes: 'Join early',
        entryPoints: [
          {
            entryPointType: 'video',
            uri: 'https://meet.example.com',
            meetingCode: 'abc',
            password: '123',
          },
          {
            entryPointType: 'phone',
            uri: 'tel:+15550123;ext=12',
            regionCode: 'US',
            pin: '007',
            entryPointFeatures: ['toll'],
          },
          { entryPointType: 'phone', uri: 'tel:+15550456', entryPointFeatures: ['tollFree'] },
          { entryPointType: 'sip', uri: 'sip:room@example.com', passcode: 'x' },
          { entryPointType: 'more', uri: 'https://example.com/details', accessCode: '42' },
        ],
      },
      attachments: [{ fileUrl: 'https://example.com/file', title: 'Brief', fileId: 'F1' }],
      guestsCanInviteOthers: false,
      guestsCanModify: true,
      guestsCanSeeOtherGuests: false,
      transparency: 'transparent',
      eventLabelId: 'L1',
      reminders: { useDefault: false },
    },
    expected: {
      id: 'E1',
      eventType: 'workingLocation',
      workingLocationProperties: { type: 'OFFICE_LOCATION', officeLocation },
      conferenceUrl: 'https://meet.example.com',
      conferenceData: {
        solutionName: 'Meet',
        joiningNotesText: 'Join early',
        videoEntryPoint: {
          uri: 'https://meet.example.com',
          codes: [
            { codeType: 'PASSWORD', value: '123' },
            { codeType: 'MEETING_CODE', value: 'abc' },
          ],
        },
        phoneEntryPoints: [
          {
            phoneNumber: '+15550123',
            regionCode: 'US',
            codes: [{ codeType: 'PIN', value: '007' }],
            isTollNumber: true,
          },
          { phoneNumber: '+15550456', isTollNumber: false },
        ],
        sipEntryPoint: {
          uri: 'sip:room@example.com',
          codes: [{ codeType: 'PASSCODE', value: 'x' }],
        },
        moreDetailsEntryPoint: {
          uri: 'https://example.com/details',
          codes: [{ codeType: 'ACCESS_CODE', value: '42' }],
        },
      },
      attachments: [{ fileUrl: 'https://example.com/file', title: 'Brief' }],
      guestPermissions: {
        guestsCanInviteOthers: false,
        guestsCanModify: true,
        guestsCanSeeGuests: false,
      },
      transparency: 'transparent',
      availability: 'AVAILABILITY_FREE',
      eventLabelId: 'L1',
      label: { id: 'L1' },
      useDefaultReminders: false,
    },
  },
  {
    name: 'cancelled',
    data: { id: 'E1', status: 'cancelled' },
    expected: { id: 'E1', status: 'cancelled' },
  },
];
