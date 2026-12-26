import { Module } from "@nestjs/common";
import { ItemsController } from "./items/items.controller.ts";
import { ItemsService } from "./items/items.service.ts";
import { CategoriesController } from "./organization/categories.controller.ts";
import { ReferenceDataController } from "./organization/reference-data.controller.ts";
import { StorageZonesController } from "./organization/storage-zones.controller.ts";
import { StockController } from "./stock/stock.controller.ts";
import { StockService } from "./stock/stock.service.ts";
import { StockCountsService } from "./stock/stock-counts.service.ts";
import { StockMovementsService } from "./stock/stock-movements.service.ts";
import { SuppliersController } from "./suppliers/suppliers.controller.ts";
import { SuppliersService } from "./suppliers/suppliers.service.ts";

@Module({
  controllers: [
    ItemsController,
    CategoriesController,
    StorageZonesController,
    ReferenceDataController,
    StockController,
    SuppliersController,
  ],
  providers: [
    ItemsService,
    StockCountsService,
    StockMovementsService,
    StockService,
    SuppliersService,
  ],
})
export class CatalogModule {}
