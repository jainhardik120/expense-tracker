const MS_PER_MINUTE = 60_000;

export const timeBetween = (later: Date | undefined, earlier: Date | undefined): Date | null => {
  if (later === undefined) {
    return earlier === undefined ? null : new Date(earlier.getTime() + MS_PER_MINUTE);
  }
  const minuteBefore = later.getTime() - MS_PER_MINUTE;
  if (earlier === undefined || minuteBefore > earlier.getTime()) {
    return new Date(minuteBefore);
  }
  const middle = Math.floor((later.getTime() + earlier.getTime()) / 2);
  return middle > earlier.getTime() && middle < later.getTime() ? new Date(middle) : null;
};

export const movedItem = <T extends { id: string }>(before: T[], after: T[]) => {
  let moved: { item: T; index: number } | null = null;
  let longest = 0;
  after.forEach((item, index) => {
    const distance = Math.abs(before.findIndex((entry) => entry.id === item.id) - index);
    if (distance > longest) {
      longest = distance;
      moved = { item, index };
    }
  });
  return moved as { item: T; index: number } | null;
};
