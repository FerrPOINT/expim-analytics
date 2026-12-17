import { Type, type Static } from '@sinclair/typebox';

export const marketplaces = ['Ozon', 'Wildberries'] as const;
export type Marketplace = typeof marketplaces[number];
const marketplace = Type.Union([Type.Literal(marketplaces[0]), Type.Literal(marketplaces[1])]);
const id = Type.Integer({ minimum: 1, maximum: 2147483647 });
const amount = Type.Integer({ minimum: 0, maximum: 100000000 });
const date = Type.String({ pattern: '^\\d{4}-\\d{2}-\\d{2}$' });
const fields = {
  productId: id, date, quantity: Type.Integer({ minimum: 1, maximum: 100000 }), unitAmount: amount
};
export const ReceiptInput = Type.Object(fields, { additionalProperties: false });
export const SaleInput = Type.Object({
  ...fields, marketplace,
  commission: amount, logistics: amount, advertising: amount
}, { additionalProperties: false });
export const Period = Type.Object({ from: Type.Optional(date), to: Type.Optional(date) }, { additionalProperties: false });
export type ReceiptInput = Static<typeof ReceiptInput>;
export type SaleInput = Static<typeof SaleInput>;
export type Period = Static<typeof Period>;

const number = Type.Number();
const string = Type.String();
const nullableString = Type.Union([string, Type.Null()]);
const category = Type.Union([Type.Literal('commission'), Type.Literal('logistics'), Type.Literal('advertising')]);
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
export const ProductSchema = Type.Object({ id: number, sku: string, name: string });
export const StockSchema = Type.Object({ id: number, product: string, quantity: number, value: number });
export const LotSchema = Type.Object({
  id: number, product: string, date: string, quantity: number, unit_cost: number, value: number
});
export const DashboardSchema = Type.Object({
  totals: Type.Object(totalFields),
  byProduct: Type.Array(Type.Object({ id: number, name: string, ...totalFields })),
  byMarketplace: Type.Array(Type.Object({ name: marketplace, ...totalFields })),
  sales: Type.Array(SaleSchema), receipts: Type.Array(ReceiptSchema),
  stock: Type.Array(StockSchema), lots: Type.Array(LotSchema), products: Type.Array(ProductSchema),
  bounds: Type.Object({ first: nullableString, last: nullableString }),
  details: Type.Array(AllocationSchema),
  expenseCategories: Type.Array(Type.Object({ category, amount: number })),
  saleExpenses: Type.Array(ExpenseSchema)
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
