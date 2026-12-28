import { Module } from "@nestjs/common";
import { ItemsController } from "./items/items.controller.ts";
import { ItemsService } from "./items/items.service.ts";
import { JournalController } from "./journal/journal.controller.ts";
import { NeedsService } from "./orders/needs.service.ts";
import { OrdersController } from "./orders/orders.controller.ts";
import { OrdersService } from "./orders/orders.service.ts";
import { CategoriesController } from "./organization/categories.controller.ts";
import { ReferenceDataController } from "./organization/reference-data.controller.ts";
import { StorageZonesController } from "./organization/storage-zones.controller.ts";
import { ProductionsController } from "./productions/productions.controller.ts";
import { ProductionsService } from "./productions/productions.service.ts";
import { RecipesController } from "./recipes/recipes.controller.ts";
import { RecipesService } from "./recipes/recipes.service.ts";
import { StockController } from "./stock/stock.controller.ts";
import { StockService } from "./stock/stock.service.ts";
import { StockCountsService } from "./stock/stock-counts.service.ts";
import { StockMovementsService } from "./stock/stock-movements.service.ts";
import { SupplierProductsController } from "./suppliers/products.controller.ts";
import { SupplierProductsService } from "./suppliers/products.service.ts";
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
    SupplierProductsController,
    OrdersController,
    RecipesController,
    ProductionsController,
    JournalController,
  ],
  providers: [
    ItemsService,
    StockCountsService,
    StockMovementsService,
    StockService,
    SuppliersService,
    SupplierProductsService,
    NeedsService,
    OrdersService,
    RecipesService,
    ProductionsService,
  ],
})
export class CatalogModule {}
