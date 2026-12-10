import {
  createAsyncThunk,
  createSelector,
  createSlice,
} from "@reduxjs/toolkit";
import type { Product } from "../domain";
import { ApiError, request } from "../api";
import { switchSession } from "./shared";
import type { CatalogState, RootState, ThunkConfig } from "./shared";

const publicProducts = (inventory: Product[]) =>
  inventory.filter((product) => !product.archived);
export const selectPublicProducts = createSelector(
  (state: RootState) => state.inventory,
  publicProducts,
);

export const fetchProducts = createAsyncThunk<
  Product[],
  { mode?: string },
  ThunkConfig
>("catalog/fetch", async () => request<Product[]>("/products"));

export type ProductEdit = {
  original?: Product;
  updated: Product;
  photoUpload?: string;
};
export const saveProduct = createAsyncThunk<Product, ProductEdit, ThunkConfig>(
  "inventory/save",
  async ({ original, updated, photoUpload }, { dispatch, rejectWithValue }) => {
    try {
      return await request<Product>(
        original ? "/products/" + original.id : "/products",
        original ? "PUT" : "POST",
        { ...updated, original, photoUpload },
      );
    } catch (error) {
      void dispatch(fetchProducts({}));
      return rejectWithValue(
        error instanceof Error ? error.message : "Не удалось сохранить товар.",
      );
    }
  },
);
export const deleteProduct = createAsyncThunk<string, string, ThunkConfig>(
  "inventory/delete",
  async (id, { dispatch, rejectWithValue }) => {
    try {
      await request<void>("/products/" + id + "?archived=true", "DELETE");
      return id;
    } catch (error) {
      if (error instanceof ApiError && [404, 409].includes(error.status)) {
        void dispatch(fetchProducts({}));
        return rejectWithValue(error.message);
      }
      throw error;
    }
  },
);

function upsertProduct(inventory: Product[], product: Product) {
  const index = inventory.findIndex((item) => item.id === product.id);
  if (index === -1) inventory.push(product);
  else inventory[index] = product;
}

const inventorySlice = createSlice({
  name: "inventory",
  initialState: [] as Product[],
  reducers: {},
  extraReducers: (builder) =>
    builder
      .addCase(saveProduct.fulfilled, (state, action) =>
        upsertProduct(state, action.payload),
      )
      .addCase(deleteProduct.fulfilled, (state, action) =>
        state.filter((p) => p.id !== action.payload),
      )
      .addCase(fetchProducts.fulfilled, (_, action) => action.payload)
      .addCase(switchSession, () => []),
});

const catalogSlice = createSlice({
  name: "catalog",
  initialState: { items: [], status: "idle", error: null } as CatalogState,
  reducers: {},
  extraReducers: (builder) =>
    builder
      .addCase(fetchProducts.pending, (state) => {
        state.status = "loading";
        state.error = null;
      })
      .addCase(fetchProducts.fulfilled, (state, action) => {
        state.status = "succeeded";
        state.items = publicProducts(action.payload);
      })
      .addCase(fetchProducts.rejected, (state, action) => {
        state.status = "failed";
        state.error = action.error.message || "Не удалось загрузить товары.";
      })
      .addCase(switchSession, () => ({
        items: [],
        status: "idle" as const,
        error: null,
      }))
      .addCase(saveProduct.fulfilled, (state, action) => {
        if (state.status !== "succeeded") return;
        upsertProduct(state.items, action.payload);
        state.items = publicProducts(state.items);
      }),
});

export const catalogReducer = catalogSlice.reducer;
export const inventoryReducer = inventorySlice.reducer;
