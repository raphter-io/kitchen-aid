import type { AccessTokenClaims } from "@app/contracts";
import { parseBody } from "@app/shared";
import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from "@nestjs/common";
import { CurrentAccess, RequireOneOf } from "../access/token.guard.ts";
import { versionOnly } from "../fields.ts";
import { IdempotencyKey } from "../writes.ts";
import { changedRecipe, newRecipe, recipeQuery } from "./recipes.schemas.ts";
import { RecipesService } from "./recipes.service.ts";

@Controller("v1/recipes")
export class RecipesController {
  readonly #recipes: RecipesService;

  constructor(@Inject(RecipesService) recipes: RecipesService) {
    this.#recipes = recipes;
  }

  @RequireOneOf("recipe.view")
  @Get()
  list(@CurrentAccess() access: AccessTokenClaims, @Query() query: unknown) {
    return this.#recipes.list(access, parseBody(recipeQuery, query));
  }

  @RequireOneOf("recipe.view")
  @Get(":recipeId")
  get(@CurrentAccess() access: AccessTokenClaims, @Param("recipeId", ParseUUIDPipe) id: string) {
    return this.#recipes.get(access, id);
  }

  @RequireOneOf("supplier.view")
  @Get(":recipeId/cost")
  cost(@CurrentAccess() access: AccessTokenClaims, @Param("recipeId", ParseUUIDPipe) id: string) {
    return this.#recipes.cost(access, id);
  }

  @RequireOneOf("recipe.view")
  @Get(":recipeId/revisions")
  revisions(
    @CurrentAccess() access: AccessTokenClaims,
    @Param("recipeId", ParseUUIDPipe) id: string,
  ) {
    return this.#recipes.revisions(access, id);
  }

  @RequireOneOf("recipe.manage")
  @Post()
  add(
    @CurrentAccess() access: AccessTokenClaims,
    @IdempotencyKey() key: string,
    @Body() body: unknown,
  ) {
    return this.#recipes.add(access, { key, target: "recipe", body: parseBody(newRecipe, body) });
  }

  @RequireOneOf("recipe.manage")
  @Patch(":recipeId")
  update(
    @CurrentAccess() access: AccessTokenClaims,
    @Param("recipeId", ParseUUIDPipe) id: string,
    @Body() body: unknown,
  ) {
    return this.#recipes.update(access, id, parseBody(changedRecipe, body));
  }

  @RequireOneOf("recipe.manage")
  @Post(":recipeId/archive")
  @HttpCode(200)
  archive(
    @CurrentAccess() access: AccessTokenClaims,
    @Param("recipeId", ParseUUIDPipe) id: string,
    @Body() body: unknown,
  ) {
    return this.#recipes.archive(access, id, parseBody(versionOnly, body).version);
  }

  @RequireOneOf("recipe.manage")
  @Post(":recipeId/restore")
  @HttpCode(200)
  restore(
    @CurrentAccess() access: AccessTokenClaims,
    @Param("recipeId", ParseUUIDPipe) id: string,
    @Body() body: unknown,
  ) {
    return this.#recipes.restore(access, id, parseBody(versionOnly, body).version);
  }
}
