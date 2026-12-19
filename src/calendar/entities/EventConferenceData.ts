import { z } from 'zod';

const Codes = z
  .array(
    z.object({
      codeType: z
        .enum([
          'CODE_TYPE_UNSPECIFIED',
          'ACCESS_CODE',
          'PASSCODE',
          'PASSWORD',
          'MEETING_CODE',
          'PIN',
        ])
        .describe('Kind of conference credential.'),
      value: z.string().describe('Code used to join.'),
    }),
  )
  .optional()
  .describe('Codes required at this entry point.');

const EntryPoint = z.object({
  uri: z.string().optional().describe('Joining URI or additional instructions.'),
  codes: Codes,
});

const PhoneEntryPoint = z.object({
  phoneNumber: z.string().optional().describe('Dial-in phone number.'),
  codes: Codes,
  regionCode: z.string().optional().describe('Country or region for this number.'),
  isTollNumber: z.boolean().optional().describe('Whether the call incurs a toll.'),
});

/** Conference joining details grouped by access method. */
export const EventConferenceData = z.object({
  solutionName: z.string().optional().describe('Conference provider name.'),
  joiningNotesText: z.string().optional().describe('Conference joining notes.'),
  videoEntryPoint: EntryPoint.optional().describe('Video conference access.'),
  phoneEntryPoints: z.array(PhoneEntryPoint).optional().describe('Dial-in options.'),
  sipEntryPoint: EntryPoint.optional().describe('SIP access.'),
  moreDetailsEntryPoint: EntryPoint.optional().describe('Additional joining instructions.'),
});
