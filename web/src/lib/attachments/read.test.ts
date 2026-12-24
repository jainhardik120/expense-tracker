import { describe, expect, it } from 'vitest';

import { readAttachment, type OcrLine } from './read';

const LINE_HEIGHT = 30;
const LEFT = 36;
const MIDDLE = 630;
const RIGHT = 820;

const at = (top: number, left: number, text: string): OcrLine => ({
  text,
  box: { left, top, right: left + text.length * 14, bottom: top + LINE_HEIGHT },
});

const row = (top: number, label: string, value?: string): OcrLine[] =>
  value === undefined ? [at(top, LEFT, label)] : [at(top, LEFT, label), at(top + 2, RIGHT, value)];

const swiggyDominos: OcrLine[] = [
  at(120, 112, 'ORDER #249328381133283'),
  at(155, 112, 'Delivered , 2 Items , ₹441'),
  at(270, 117, "Domino's Pizza"),
  at(620, 117, 'Order delivered on September 26, 0:08 AM'),
  at(652, 117, 'by BAPINA MOHARANA'),
  ...row(805, 'BILL DETAILS'),
  ...row(920, 'Cheese Volcano Farmhouse x 1', '₹349'),
  ...row(1015, 'Paneer & Capsicum Pizza Mania x 1', '₹109'),
  ...row(1160, 'Item Total', '₹458'),
  ...row(1220, 'Restaurant Packaging', '₹30'),
  ...row(1275, 'Platform fee with GST', '₹17.98'),
  ...row(1330, 'Discount Applied (SWIGGYIT)', '-₹85'),
  ...row(1385, 'Delivery Fee', 'FREE'),
  ...row(1440, 'Taxes', '₹20.15'),
  at(1510, LEFT, 'Paid Via Credit/Debit card'),
  at(1510, MIDDLE, 'Bill Total'),
  at(1512, RIGHT, '₹441'),
];

const blinkitMccain: OcrLine[] = [
  ...row(215, 'Order summary'),
  ...row(260, 'Arrived at 10:36 pm'),
  ...row(310, 'Download Invoice'),
  ...row(380, '3 items in this order'),
  at(480, 200, 'McCain Potato Cheese Nuggets Shotz'),
  at(520, 200, '250 g x 1'),
  at(520, 790, '₹170 ₹99'),
  ...row(1300, 'MRP', '₹410'),
  ...row(1350, 'Product discount', '-₹182'),
  ...row(1400, 'Item total', '₹228'),
  ...row(1450, 'Handling charge', '+₹12'),
  ...row(1500, 'Delivery charges', 'FREE'),
  ...row(1550, 'Bill total', '₹240'),
  ...row(1690, 'Order details'),
  ...row(1780, 'Order id'),
];

const blinkitHaldiram: OcrLine[] = [
  ...row(150, 'Order summary'),
  ...row(185, 'Arrived at 6:02 pm'),
  ...row(1175, 'MRP', '₹790'),
  ...row(1210, 'Product discount', '-₹267'),
  ...row(1245, 'Item total', '₹523'),
  ...row(1280, 'Handling charge', '+₹12'),
  ...row(1315, 'Delivery charges', 'FREE'),
  ...row(1350, 'Bill total', '₹535'),
  ...row(1515, 'Order id'),
  ...row(1550, 'ORD25371108014'),
  ...row(1590, 'Payment'),
  ...row(1620, 'Paid via Card (XXXX XXXX 1003)'),
  ...row(1735, 'Order placed'),
  ...row(1765, "placed on Sun, 01 Nov'26, 5:46 PM"),
];

describe('readAttachment', () => {
  it('reads a Swiggy order: bill total, delivery date without a year and the app from the file name', () => {
    expect(
      readAttachment({
        lines: swiggyDominos,
        fileName: 'Screenshot_20261115_063931_Swiggy.jpg',
        today: '2026-11-15',
      }),
    ).toEqual({
      amount: 441,
      date: '2026-09-26',
      time: '00:08',
      cardLast4: null,
      reference: null,
      merchant: 'Swiggy',
      capturedAt: '2026-11-15T06:39',
    });
  });

  it('takes the bill total over a larger MRP and keeps only the time when no date is shown', () => {
    const reading = readAttachment({
      lines: blinkitMccain,
      fileName: 'Screenshot_20261115_063852_Blinkit.jpg',
      today: '2026-11-15',
    });
    expect(reading.amount).toBe(240);
    expect(reading.date).toBeNull();
    expect(reading.time).toBe('22:36');
    expect(reading.merchant).toBe('Blinkit');
  });

  it('prefers the order-placed date over the arrival time and reads the card number', () => {
    const reading = readAttachment({ lines: blinkitHaldiram, today: '2026-11-15' });
    expect(reading).toMatchObject({
      amount: 535,
      date: '2026-11-01',
      time: '17:46',
      cardLast4: '1003',
      merchant: null,
      capturedAt: null,
    });
  });

  it('reads decimal totals with thousands separators', () => {
    const reading = readAttachment({
      lines: [
        ...row(1140, 'MRP', '₹1,573'),
        ...row(1240, 'Item total', '₹1,407'),
        ...row(1290, 'Promo discount...', '-₹140.70'),
        ...row(1440, 'Bill total', '₹1,278.30'),
        ...row(1810, 'Paid via Card (XXXX XXXX 0121)'),
      ],
      today: '2026-11-15',
    });
    expect(reading.amount).toBeCloseTo(1278.3);
    expect(reading.cardLast4).toBe('0121');
  });

  it('pairs a label with an amount on the next line when there are no positions', () => {
    const reading = readAttachment({
      lines: [{ text: 'MRP' }, { text: '₹410' }, { text: 'Bill total' }, { text: '₹240' }],
      today: '2026-11-15',
    });
    expect(reading.amount).toBe(240);
  });

  it('reads a UPI receipt: the only amount, the 12-digit reference and a dated line', () => {
    const reading = readAttachment({
      lines: [
        { text: '₹1,500' },
        { text: 'Paid to Kalyan' },
        { text: 'Completed' },
        { text: '5 Jan 2025, 9:14 pm' },
        { text: 'UPI transaction ID' },
        { text: '500587168386' },
      ],
      today: '2026-11-15',
    });
    expect(reading).toMatchObject({
      amount: 1500,
      date: '2025-01-05',
      time: '21:14',
      reference: '500587168386',
    });
  });

  it('puts a month-and-day date in the previous year when it would be after the capture', () => {
    const reading = readAttachment({
      lines: [{ text: 'Order delivered on December 30, 9:00 PM' }, { text: 'Bill Total ₹100' }],
      fileName: 'Screenshot_20260105_101010_Swiggy.jpg',
      today: '2026-11-15',
    });
    expect(reading.date).toBe('2025-12-30');
  });

  it('ignores words that only start like a month', () => {
    const reading = readAttachment({
      lines: [{ text: 'Market 12 road' }, { text: 'Total ₹50' }],
      today: '2026-11-15',
    });
    expect(reading.date).toBeNull();
  });

  it('adds up every tax invoice in a merged order PDF', () => {
    const invoice = (top: number, total: string, words: string): OcrLine[] => [
      at(top, LEFT, 'Tax Invoice'),
      at(top + 40, LEFT, 'BLINK COMMERCE PRIVATE LIMITED'),
      at(top + 80, LEFT, 'Name : Hardik Jain'),
      at(top + 80, MIDDLE, 'Invoice Date : 2026-10-18'),
      at(top + 160, LEFT, 'Total'),
      at(top + 160, RIGHT, total),
      at(top + 200, LEFT, `Amount in Words: ${words}`),
      at(top + 260, LEFT, 'GST rates made effective by Govt. from 22 Sep 2025 onwards.'),
    ];
    expect(
      readAttachment({
        lines: [
          ...invoice(100, '12.00', 'Rupees Twelve Only'),
          ...invoice(1100, '109.00', 'Rupees One Hundred Nine Only'),
        ],
        fileName: 'RetailForwardOrder_3889451980_merged.pdf',
        today: '2026-11-15',
      }),
    ).toMatchObject({ amount: 121, date: '2026-10-18', merchant: 'Blinkit' });
  });
});
