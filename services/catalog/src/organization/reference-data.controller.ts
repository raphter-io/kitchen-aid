import { Controller, Get, Inject } from "@nestjs/common";
import pg from "pg";
import { RequireOneOf } from "../access/token.guard.ts";

@Controller("v1/reference-data")
export class ReferenceDataController {
  readonly #pool: pg.Pool;

  constructor(@Inject(pg.Pool) pool: pg.Pool) {
    this.#pool = pool;
  }

  @RequireOneOf("stock.view", "stock_count.submit")
  @Get()
  async read() {
    const { rows } = await this.#pool.query<{ data: object }>(
      `SELECT json_build_object(
         'units', ARRAY(SELECT json_build_object('code', code, 'label', label,
           'dimension', dimension, 'factor', factor) FROM units ORDER BY position),
         'vatRates', ARRAY(SELECT json_build_object('code', code, 'country', country,
           'percentage', percentage) FROM vat_rates ORDER BY country, percentage)
       ) AS data`,
    );
    return rows[0]?.data;
  }
}
