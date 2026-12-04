import { defineConfig } from "vite"

export default defineConfig({
  // ビルド結果を任意のサブパス（例: /main/、/feature-x/）に置いても動くよう相対パスにする
  base: "./",
})
