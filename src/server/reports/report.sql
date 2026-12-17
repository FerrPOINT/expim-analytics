-- One row per sale. Aggregate each child relation before joining to avoid multiplication.
WITH costs AS (
  SELECT a.sale_id, SUM(a.quantity * r.unit_cost) AS cogs
  FROM allocations a JOIN receipts r ON r.id = a.receipt_id
  GROUP BY a.sale_id
), fees AS (
  SELECT sale_id, SUM(amount) AS expenses
  FROM expenses GROUP BY sale_id
)
SELECT s.id, s.date, s.product_id, p.name AS product, s.marketplace,
       s.quantity, s.unit_price, s.quantity * s.unit_price AS revenue,
       COALESCE(c.cogs, 0) AS cogs, COALESCE(f.expenses, 0) AS expenses
FROM sales s JOIN products p ON p.id = s.product_id
LEFT JOIN costs c ON c.sale_id = s.id
LEFT JOIN fees f ON f.sale_id = s.id
WHERE s.date BETWEEN ? AND ?
ORDER BY s.date DESC, s.id DESC;
