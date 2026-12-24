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

export const tradeResult = ({
  invested,
  paid,
  closedFor,
  received,
}: {
  invested: number;
  paid: number | null;
  closedFor: number | null;
  received: number | null;
}) => {
  const buyFees = paid === null ? null : paid - invested;
  const saleFees = closedFor === null || received === null ? null : closedFor - received;
  const fees = buyFees === null && saleFees === null ? null : (buyFees ?? 0) + (saleFees ?? 0);
  const traded = (buyFees === null ? 0 : invested) + (saleFees === null ? 0 : (closedFor ?? 0));
  return {
    fees: fees === null ? null : roundAmount(fees),
    feePercentage: fees === null || traded === 0 ? null : fees / traded,
    netResult: received === null ? null : roundAmount(received - (paid ?? invested)),
  };
};
