import type { AdminApiContext } from "@shopify/shopify-app-remix/server";

export interface ShopifyProduct {
  id: string;
  title: string;
  description: string;
  descriptionHtml: string;
  vendor: string;
  productType: string;
  tags: string[];
  status: string;
  handle: string;
  seo: { title: string | null; description: string | null };
  variants: { nodes: Array<{ id: string; title: string; price: string; sku: string | null }> };
  images: { nodes: Array<{ id: string; url: string; altText: string | null }> };
  featuredImage: { url: string; altText: string | null } | null;
}

export interface ProductUpdateInput {
  id: string;
  descriptionHtml?: string;
  seo?: { title?: string; description?: string };
}

const GET_PRODUCTS_QUERY = `#graphql
  query GetProducts($first: Int!, $after: String, $query: String) {
    products(first: $first, after: $after, query: $query) {
      pageInfo { hasNextPage endCursor }
      nodes {
        id title description descriptionHtml vendor productType tags status handle
        seo { title description }
        variants(first: 10) { nodes { id title price sku } }
        images(first: 5) { nodes { id url altText } }
        featuredImage { url altText }
      }
    }
  }
`;

const GET_PRODUCT_QUERY = `#graphql
  query GetProduct($id: ID!) {
    product(id: $id) {
      id title description descriptionHtml vendor productType tags status handle
      seo { title description }
      variants(first: 100) { nodes { id title price sku } }
      images(first: 10) { nodes { id url altText } }
      featuredImage { url altText }
    }
  }
`;

const UPDATE_PRODUCT_MUTATION = `#graphql
  mutation UpdateProduct($input: ProductInput!) {
    productUpdate(input: $input) {
      product { id title descriptionHtml seo { title description } }
      userErrors { field message }
    }
  }
`;

const GET_PRODUCTS_COUNT_QUERY = `#graphql
  query GetProductsCount { productsCount { count } }
`;

export async function getProducts(
  admin: AdminApiContext["admin"],
  options: { first?: number; after?: string; query?: string } = {}
) {
  const response = await admin.graphql(GET_PRODUCTS_QUERY, {
    variables: { first: options.first || 25, after: options.after || null, query: options.query || null },
  });
  const data = await response.json();
  if (data.errors) throw new Error("Failed to fetch products");
  return { products: data.data.products.nodes, pageInfo: data.data.products.pageInfo };
}

export async function getProduct(admin: AdminApiContext["admin"], productId: string) {
  const response = await admin.graphql(GET_PRODUCT_QUERY, { variables: { id: productId } });
  const data = await response.json();
  if (data.errors) throw new Error("Failed to fetch product");
  return data.data.product;
}

export async function updateProduct(admin: AdminApiContext["admin"], input: ProductUpdateInput) {
  const response = await admin.graphql(UPDATE_PRODUCT_MUTATION, {
    variables: {
      input: {
        id: input.id,
        ...(input.descriptionHtml && { descriptionHtml: input.descriptionHtml }),
        ...(input.seo && { seo: input.seo }),
      },
    },
  });
  const data = await response.json();
  if (data.errors) return { success: false, errors: data.errors.map((e: any) => e.message) };
  const userErrors = data.data.productUpdate.userErrors;
  if (userErrors.length > 0) return { success: false, errors: userErrors.map((e: any) => `${e.field}: ${e.message}`) };
  return { success: true };
}

export async function getProductsCount(admin: AdminApiContext["admin"]) {
  const response = await admin.graphql(GET_PRODUCTS_COUNT_QUERY);
  const data = await response.json();
  if (data.errors) return 0;
  return data.data.productsCount.count;
}

export function productToAIInput(product: ShopifyProduct) {
  return {
    title: product.title,
    description: product.description,
    vendor: product.vendor,
    productType: product.productType,
    tags: product.tags,
    variants: product.variants.nodes.map(v => ({ title: v.title, price: v.price, sku: v.sku || undefined })),
    images: product.images.nodes.map(img => ({ url: img.url, altText: img.altText || undefined })),
  };
}
