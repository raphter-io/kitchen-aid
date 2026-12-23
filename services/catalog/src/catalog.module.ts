import { Module } from "@nestjs/common";
import { ItemsController } from "./items/items.controller.ts";
import { ItemsService } from "./items/items.service.ts";
import { CategoriesController } from "./organization/categories.controller.ts";
import { ReferenceDataController } from "./organization/reference-data.controller.ts";
import { StorageZonesController } from "./organization/storage-zones.controller.ts";

@Module({
  controllers: [
    ItemsController,
    CategoriesController,
    StorageZonesController,
    ReferenceDataController,
  ],
  providers: [ItemsService],
})
export class CatalogModule {}
