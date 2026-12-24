import { is } from 'drizzle-orm';

import * as authSchema from '../../src/db/auth-schema';
import { columnKind, type ColumnKind, getTableConfig, Table } from '../../src/db/dialect/columns';
import * as schema from '../../src/db/schema';

export type { ColumnKind };

export type CopyTable = {
  name: string;
  columns: { name: string; kind: ColumnKind }[];
  parents: string[];
};

const allTables = () =>
  [...Object.values(schema), ...Object.values(authSchema)].filter((value) =>
    is(value, Table),
  ) as unknown as Table[];

const describeTable = (table: Table): CopyTable => {
  const config = getTableConfig(table);
  return {
    name: config.name,
    columns: config.columns.map((column) => ({
      name: column.name,
      kind: columnKind(String(column.columnType)),
    })),
    parents: config.foreignKeys
      .map((key) => getTableConfig(key.reference().foreignTable).name)
      .filter((name) => name !== config.name),
  };
};

export const copyTables = (): CopyTable[] =>
  allTables()
    .map(describeTable)
    .filter((table) => table.name !== 'write_versions');
