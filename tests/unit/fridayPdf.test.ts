import { writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { emptyFriday, type FridayData } from '@/lib/admin/friday';
import { buildFridayPdf } from '@/lib/admin/friday/pdf';

const sample = (): FridayData => ({
  ...emptyFriday(),
  summary: 'Three stays, two clean turnovers, one AC fix before it became a complaint. Rates raised for the Oct 16 weekend.',
  noDecision: false,
  decisions: '1. Replace the bedroom blackout curtain, $64 at cost (above your limit).',
  replyBy: '2026-10-13',
  messages: '41',
  tables: {
    stays: [['Daniel R.', '2026-10-02', '2026-10-04', '2', '4', 'Arrived late, self check-in worked fine'], ['Mariana G.', '2026-10-04', '2026-10-07', '3', '2', 'Asked for early check-in, granted at 1pm'], ['Kevin T.', '2026-10-07', '2026-10-10', '3', '3', 'In house now']],
    turnovers: [['2026-10-04', 'Cleaner (named)', 'Yes, 2:40pm', 'Passed', '12 photos'], ['2026-10-07', 'Cleaner (backup)', 'Yes, 3:05pm', 'Issue found, fixed', '14 photos']],
    repairs: [['2026-10-05', 'Bedroom AC not cooling', 'Filter replaced, coil cleaned', 'HVAC', '95', 'Attached'], ['2026-10-07', 'Stain on sofa cushion', 'Cushion cover cleaned same day', 'Cleaner', '0', 'None'], ['2026-10-07', 'Restock', 'Coffee pods, dish soap, trash bags', 'Vinclo', '38.4', 'Attached']],
    pricing: [['Weekend base rate up 9%', 'Oct 16 to Oct 18', 'Two concerts nearby, comp set filling fast'], ['Minimum stay 3 to 2 nights', 'Oct 20 to Nov 5', 'Fill weekday gaps between bookings'], ['Last-minute discount 10%', 'Oct 11 to Oct 13', 'Three open nights inside the 5-day window']],
    issues: [['Wi-Fi dropped Saturday 10pm', 'Guided router restart by chat in 8 min', 'Guest back online, 5-star review'], ['Guest asked to bring a dog', 'Declined per your no-pets rule', 'Guest kept the booking']],
    reviews: [['2026-10-05', '5', 'Spotless, easy check-in', 'None needed'], ['2026-10-08', '4', 'Bedroom warm first night', 'AC serviced Oct 5']],
    requests: [['Block Nov 21 to Nov 24 for family', '2026-10-08', 'Done, same day'], ['Add beach chairs to amenities', '2026-10-08', 'Approved, arriving Oct 12']],
  },
  booked: { n30: '19', of30: '30', n60: '27', of60: '60', blocked: '4' },
  response: { guestsDay: ['97%', '95%'], guestsNight: ['100%', '100%'], owner: ['100%', '100%'] },
  weekAhead: ['Two check-ins: Sat, Oct 10 and Wed, Oct 14', 'Pest control, scheduled Tue, Oct 13 at 10am', 'Beach chairs delivered and listed, Mon, Oct 12'],
  datesToKnow: ['City STR registration renewal, Nov 15', 'HOA guest registration renewal, Nov 1', 'Peak season booking window open now'],
});

describe('friday pdf', () => {
  it('writes the data onto the template', async () => {
    const bytes = await buildFridayPdf(sample(), { owner: 'Laura M.', property: 'Brickell 2BR, Unit 3104', week: 'Fri, Oct 2 to Thu, Oct 8', fileNo: '014', approvalLimit: 50 });
    expect(Buffer.from(bytes.slice(0, 5)).toString()).toBe('%PDF-');
    if (process.env.FRIDAY_OUT) writeFileSync(process.env.FRIDAY_OUT, bytes);
    const blank = await buildFridayPdf(emptyFriday(), { owner: '', property: '', week: '', fileNo: '' });
    expect(blank.length).toBeGreaterThan(50_000);
  });
});
