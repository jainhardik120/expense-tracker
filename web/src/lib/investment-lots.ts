const UNIT_DECIMALS = 8;
const AMOUNT_DECIMALS = 2;

export const roundUnits = (value: number) => Number(value.toFixed(UNIT_DECIMALS));

const roundAmount = (value: number) => Number(value.toFixed(AMOUNT_DECIMALS));

export const splitLot = (lot: { units: number; cost: number }, unitsSold: number) => {
  const soldCost = roundAmount((lot.cost * unitsSold) / lot.units);
  return {
    sold: { units: unitsSold, cost: soldCost },
    left: {
      units: roundUnits(lot.units - unitsSold),
      cost: roundAmount(lot.cost - soldCost),
    },
  };
};
