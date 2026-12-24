export class SheetLayoutError extends Error {
  constructor() {
    super('Could not find a date, description and amount header in this spreadsheet');
  }
}
