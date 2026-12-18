import { Type, type Static } from '@sinclair/typebox';
import { marketplaces } from './marketplaces.ts';
export { marketplaces, type Marketplace } from './marketplaces.ts';

const marketplace = Type.Union([Type.Literal(marketplaces[0]), Type.Literal(marketplaces[1])]);
export const expenseCategory = Type.Union([Type.Literal('commission'), Type.Literal('logistics'), Type.Literal('advertising')]);
export type ExpenseCategory = Static<typeof expenseCategory>;
const id = Type.Integer({ minimum: 1, maximum: 2147483647 });
const amount = Type.Integer({ minimum: 0, maximum: 100000000 });
const date = Type.String({ pattern: '^\\d{4}-\\d{2}-\\d{2}$' });
const fields = {
  productId: id, date, quantity: Type.Integer({ minimum: 1, maximum: 100000 }), unitAmount: amount
};
export const ReceiptInput = Type.Object(fields, { additionalProperties: false });
export const ProductInput = Type.Object({
  sku: Type.String({ minLength: 1, maxLength: 80 }), name: Type.String({ minLength: 1, maxLength: 200 }),
  ozonId: Type.Optional(Type.String({ minLength: 1, maxLength: 100 })),
  wildberriesId: Type.Optional(Type.String({ minLength: 1, maxLength: 100 }))
}, { additionalProperties: false });
export type ProductInput = Static<typeof ProductInput>;
export const SaleInput = Type.Object({
  ...fields, marketplace,
  commission: amount, logistics: amount, advertising: amount
}, { additionalProperties: false });
export const Period = Type.Object({ from: Type.Optional(date), to: Type.Optional(date) }, { additionalProperties: false });
export type ReceiptInput = Static<typeof ReceiptInput>;
export type SaleInput = Static<typeof SaleInput>;
export type Period = Static<typeof Period>;
export const SalesFilter = Type.Object({
  productId: Type.Optional(id), marketplace: Type.Optional(marketplace), expenseCategory: Type.Optional(expenseCategory)
}, { additionalProperties: false });
export type SalesFilter = Static<typeof SalesFilter>;

const number = Type.Number();
const string = Type.String();
const nullableString = Type.Union([string, Type.Null()]);
const category = expenseCategory;
const totalFields = {
  revenue: number, cogs: number, expenses: number, profit: number,
  margin: Type.Union([number, Type.Null()]), quantity: number
};
export const SaleSchema = Type.Object({
  id: number, date: string, product_id: number, product: string, marketplace,
  quantity: number, unit_price: number, revenue: number, cogs: number, expenses: number
});
export const ReceiptSchema = Type.Object({
  id: number, product_id: number, date: string, quantity: number, unit_cost: number, product: string
});
export const AllocationSchema = Type.Object({
  sale_id: number, receipt_id: number, date: string, quantity: number, unit_cost: number, amount: number
});
export const ExpenseSchema = Type.Object({ sale_id: number, category, amount: number });
const mappings = { ozonId: nullableString, wildberriesId: nullableString };
export const ProductSchema = Type.Object({ id: number, sku: string, name: string, ...mappings });
export const MappingInput = Type.Object({ ozonId: Type.Union([Type.String({ minLength: 1, maxLength: 100 }), Type.Null()]),
  wildberriesId: Type.Union([Type.String({ minLength: 1, maxLength: 100 }), Type.Null()]) }, { additionalProperties: false });
export type MappingInput = Static<typeof MappingInput>;
export const StockSchema = Type.Object({ id: number, product: string, quantity: number, value: number });
export const LotSchema = Type.Object({
  id: number, product: string, date: string, quantity: number, unit_cost: number, value: number
});
export const DashboardSchema = Type.Object({
  dataMode: Type.Union([Type.Literal('example'), Type.Literal('demo'), Type.Literal('local')]),
  totals: Type.Object(totalFields),
  byProduct: Type.Array(Type.Object({ id: number, sku: string, name: string, ...mappings, ...totalFields })),
  byMarketplace: Type.Array(Type.Object({ name: marketplace, ...totalFields })),
  recentSales: Type.Array(SaleSchema), stockValue: number,
  bounds: Type.Object({ first: nullableString, last: nullableString }),
  expenseCategories: Type.Array(Type.Object({ category, amount: number })),
  closedThrough: nullableString
});
export const ClosePeriodInput = Type.Object({ through: date }, { additionalProperties: false });
export const ReturnInput = Type.Object({ saleId: id, date, quantity: Type.Integer({ minimum: 1, maximum: 100000 }) }, { additionalProperties: false });
export const ReturnSchema = Type.Object({ id: number, sale_id: number, date: string, quantity: number,
  product: string, marketplace, revenue: number, cogs: number });
export type ReturnRecord = Static<typeof ReturnSchema>;
export const CorrectionHistorySchema = Type.Object({ id: number, occurred_at: string, actor: nullableString,
  previous_data: string, next_data: string });
export type CorrectionHistory = Static<typeof CorrectionHistorySchema>;
export const SourceSchema = Type.Object({ id: number, version: number, marketplace, account: string, externalId: string, date: string,
  status: Type.Union([Type.Literal('unlinked'), Type.Literal('changed'), Type.Literal('missing'), Type.Literal('difference'), Type.Literal('reviewed')]),
  saleId: Type.Union([number, Type.Null()]), expectedRevenue: Type.Union([number, Type.Null()]),
  expectedExpenses: Type.Union([number, Type.Null()]), actualRevenue: Type.Union([number, Type.Null()]), actualExpenses: Type.Union([number, Type.Null()]) });
export type SourceRecord = Static<typeof SourceSchema>;
export const SourceSaleSchema = Type.Object({ productId: Type.Union([number, Type.Null()]), date: string,
  quantity: number, revenue: number });
export const SourceDetailSchema = Type.Object({ record: SourceSchema, payload: string,
  sale: Type.Union([SourceSaleSchema, Type.Null()]) });
export type SourceDetail = Static<typeof SourceDetailSchema>;
const controlAmount = Type.Integer({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER });
export const SourceReconcileInput = Type.Object({ version: id, saleId: id, revenue: controlAmount, expenses: controlAmount }, { additionalProperties: false });
export const SourceApplyInput = Type.Object({ version: id, saleId: Type.Union([id, Type.Null()]), sale: SaleInput,
  revenue: controlAmount, expenses: controlAmount }, { additionalProperties: false });
export type SourceApply = Static<typeof SourceApplyInput>;
export const SourceCheckSchema = Type.Object({ id: number, marketplace, account: string, reportId: string, currency: string,
  expected: string, actual: string, matches: Type.Boolean(), occurredAt: string });
export type SourceCheck = Static<typeof SourceCheckSchema>;
export const SaleDetailSchema = Type.Object({
  sale: SaleSchema, returnedQuantity: number, allocations: Type.Array(AllocationSchema), expenses: Type.Array(ExpenseSchema),
  revisions: Type.Array(Type.Object({ occurred_at: string, source_kind: string, source_id: number,
    previous_cogs: number, next_cogs: number }))
});
export const InventorySchema = Type.Object({
  stock: Type.Array(StockSchema), lots: Type.Array(LotSchema), total: number
});
export const CreatedSchema = Type.Object({ id: number });
export const TotalsSchema = Type.Object(totalFields);
export type Totals = Static<typeof TotalsSchema>;
export type Sale = Static<typeof SaleSchema>;
export type Receipt = Static<typeof ReceiptSchema>;
export type Allocation = Static<typeof AllocationSchema>;
export type Expense = Static<typeof ExpenseSchema>;
export type Product = Static<typeof ProductSchema>;
export type Stock = Static<typeof StockSchema>;
export type Lot = Static<typeof LotSchema>;
export type Dashboard = Static<typeof DashboardSchema>;
export type SaleDetail = Static<typeof SaleDetailSchema>;
export type Inventory = Static<typeof InventorySchema>;
export type Page<T> = { items: T[]; total: number };
