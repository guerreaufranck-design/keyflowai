import type { ActionFunctionArgs, LoaderFunctionArgs } from "@remix-run/node";
import { json } from "@remix-run/node";
import { useLoaderData, useFetcher, useSearchParams } from "@remix-run/react";
import { useState, useCallback, useEffect } from "react";
import { Page, Layout, Card, BlockStack, Text, Button, Select, TextField, Banner, Spinner, InlineStack, Box, Tabs, Divider, Thumbnail, Badge, Modal, Checkbox } from "@shopify/polaris";
import { ImageIcon, RefreshIcon, CheckIcon } from "@shopify/polaris-icons";
import { authenticate } from "../shopify.server";
import { prisma } from "../lib/db.server";
import { getProducts, getProduct, updateProduct, productToAIInput } from "../lib/shopify.server";
import { generateProductDescriptions, type GeneratedDescriptions } from "../lib/gemini.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { admin, session } = await authenticate.admin(request);
  const url = new URL(request.url);
  const selectedProductId = url.searchParams.get("product");
  const store = await prisma.store.findUnique({ where: { shopDomain: session.shop } });
  const { products } = await getProducts(admin, { first: 50 });
  let selectedProduct = null;
  if (selectedProductId) selectedProduct = await getProduct(admin, selectedProductId);

  return json({
    store,
    products: products.map((p) => ({ id: p.id, title: p.title, image: p.featuredImage?.url || null, status: p.status })),
    selectedProduct,
  });
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const { admin, session } = await authenticate.admin(request);
  const formData = await request.formData();
  const intent = formData.get("intent") as string;
  const store = await prisma.store.findUnique({ where: { shopDomain: session.shop } });
  if (!store) return json({ error: "Store not found" }, { status: 404 });

  if (intent === "generate") {
    const productId = formData.get("productId") as string;
    const keywords = (formData.get("keywords") as string)?.split(",").map(k => k.trim()).filter(Boolean);
    try {
      const product = await getProduct(admin, productId);
      if (!product) return json({ error: "Product not found" }, { status: 404 });
      const aiInput = productToAIInput(product);
      const brandVoice = store.brandVoice ? { tone: store.toneStyle || "professional", targetAudience: store.targetAudience || undefined, customInstructions: store.brandVoice } : undefined;
      const descriptions = await generateProductDescriptions(aiInput, brandVoice, keywords);
      const generation = await prisma.generation.create({
        data: { storeId: store.id, productId, productTitle: product.title, inputData: aiInput as any, generatedContent: descriptions as any, status: "GENERATED" },
      });
      await prisma.store.update({ where: { id: store.id }, data: { creditsUsed: { increment: 1 } } });
      return json({ success: true, descriptions, generationId: generation.id });
    } catch (error) {
      return json({ error: error instanceof Error ? error.message : "Failed to generate" }, { status: 500 });
    }
  }

  if (intent === "publish") {
    const productId = formData.get("productId") as string;
    const generationId = formData.get("generationId") as string;
    const selectedVariant = formData.get("variant") as string;
    const description = formData.get("description") as string;
    const metaTitle = formData.get("metaTitle") as string;
    const metaDescription = formData.get("metaDescription") as string;
    try {
      const result = await updateProduct(admin, {
        id: productId,
        descriptionHtml: `<p>${description.replace(/\n/g, "</p><p>")}</p>`,
        seo: { title: metaTitle || undefined, description: metaDescription || undefined },
      });
      if (!result.success) return json({ error: result.errors?.join(", ") }, { status: 400 });
      if (generationId) await prisma.generation.update({ where: { id: generationId }, data: { status: "PUBLISHED", selectedVariant, publishedAt: new Date() } });
      return json({ success: true, published: true });
    } catch (error) {
      return json({ error: error instanceof Error ? error.message : "Failed to publish" }, { status: 500 });
    }
  }
  return json({ error: "Invalid action" }, { status: 400 });
};

export default function GeneratePage() {
  const { products, selectedProduct } = useLoaderData<typeof loader>();
  const fetcher = useFetcher<any>();
  const [searchParams, setSearchParams] = useSearchParams();
  const [selectedProductId, setSelectedProductId] = useState(selectedProduct?.id || "");
  const [keywords, setKeywords] = useState("");
  const [selectedTab, setSelectedTab] = useState(0);
  const [editedDescriptions, setEditedDescriptions] = useState<GeneratedDescriptions | null>(null);
  const [showPublishModal, setShowPublishModal] = useState(false);
  const [publishSeo, setPublishSeo] = useState(true);

  const isLoading = fetcher.state !== "idle";
  const descriptions = fetcher.data?.descriptions || editedDescriptions;
  const generationId = fetcher.data?.generationId;

  const productOptions = [{ label: "Select a product...", value: "" }, ...products.map((p) => ({ label: p.title, value: p.id }))];

  const handleProductChange = useCallback((value: string) => {
    setSelectedProductId(value);
    setEditedDescriptions(null);
    value ? setSearchParams({ product: value }) : setSearchParams({});
  }, [setSearchParams]);

  const handleGenerate = useCallback(() => {
    if (!selectedProductId) return;
    const formData = new FormData();
    formData.append("intent", "generate");
    formData.append("productId", selectedProductId);
    if (keywords) formData.append("keywords", keywords);
    fetcher.submit(formData, { method: "POST" });
  }, [selectedProductId, keywords, fetcher]);

  const handlePublish = useCallback(() => {
    if (!selectedProductId || !descriptions) return;
    const variants = ["short", "medium", "long"] as const;
    const selectedVariant = variants[selectedTab];
    const formData = new FormData();
    formData.append("intent", "publish");
    formData.append("productId", selectedProductId);
    formData.append("variant", selectedVariant);
    formData.append("description", descriptions[selectedVariant]);
    if (generationId) formData.append("generationId", generationId);
    if (publishSeo) {
      formData.append("metaTitle", descriptions.metaTitle);
      formData.append("metaDescription", descriptions.metaDescription);
    }
    fetcher.submit(formData, { method: "POST" });
    setShowPublishModal(false);
  }, [selectedProductId, descriptions, selectedTab, generationId, publishSeo, fetcher]);

  useEffect(() => {
    if (fetcher.data?.descriptions) setEditedDescriptions(fetcher.data.descriptions);
  }, [fetcher.data?.descriptions]);

  const tabs = [{ id: "short", content: "Short (~50 words)" }, { id: "medium", content: "Medium (~100 words)" }, { id: "long", content: "Long (~200 words)" }];
  const selectedVariant = ["short", "medium", "long"][selectedTab] as keyof GeneratedDescriptions;
  const currentDescription = descriptions?.[selectedVariant] || "";

  return (
    <Page title="Generate Description" backAction={{ content: "Dashboard", url: "/app" }} primaryAction={descriptions ? { content: "Publish to Shopify", icon: CheckIcon, onAction: () => setShowPublishModal(true), loading: isLoading && fetcher.formData?.get("intent") === "publish" } : undefined}>
      <Layout>
        <Layout.Section variant="oneThird">
          <BlockStack gap="400">
            <Card>
              <BlockStack gap="400">
                <Text variant="headingMd" as="h2">Select Product</Text>
                <Select label="Product" labelHidden options={productOptions} value={selectedProductId} onChange={handleProductChange} />
                {selectedProduct && (
                  <Box padding="400" background="bg-surface-secondary" borderRadius="200">
                    <BlockStack gap="300">
                      <Thumbnail source={selectedProduct.featuredImage?.url || ImageIcon} alt={selectedProduct.title} size="large" />
                      <Text variant="headingSm" as="h3">{selectedProduct.title}</Text>
                      <Badge tone={selectedProduct.status === "ACTIVE" ? "success" : "info"}>{selectedProduct.status}</Badge>
                    </BlockStack>
                  </Box>
                )}
              </BlockStack>
            </Card>
            <Card>
              <BlockStack gap="400">
                <Text variant="headingMd" as="h2">Options</Text>
                <TextField label="Target Keywords" value={keywords} onChange={setKeywords} placeholder="luxury, handmade, eco-friendly" helpText="Comma-separated" autoComplete="off" />
                <Button variant="primary" size="large" fullWidth onClick={handleGenerate} disabled={!selectedProductId} loading={isLoading && fetcher.formData?.get("intent") === "generate"} icon={RefreshIcon}>Generate Descriptions</Button>
              </BlockStack>
            </Card>
          </BlockStack>
        </Layout.Section>
        <Layout.Section>
          <Card>
            <BlockStack gap="400">
              <InlineStack align="space-between">
                <Text variant="headingMd" as="h2">Generated Content</Text>
                {descriptions && <Button onClick={handleGenerate} icon={RefreshIcon} disabled={isLoading}>Regenerate</Button>}
              </InlineStack>
              {fetcher.data?.error && <Banner tone="critical">{fetcher.data.error}</Banner>}
              {fetcher.data?.published && <Banner tone="success">Description published successfully!</Banner>}
              {isLoading && fetcher.formData?.get("intent") === "generate" ? (
                <Box padding="800"><BlockStack gap="400" inlineAlign="center"><Spinner size="large" /><Text variant="bodyMd" as="p" tone="subdued">Generating AI descriptions...</Text></BlockStack></Box>
              ) : descriptions ? (
                <BlockStack gap="400">
                  <Tabs tabs={tabs} selected={selectedTab} onSelect={setSelectedTab} />
                  <TextField label="Description" labelHidden value={currentDescription} onChange={(value) => editedDescriptions && setEditedDescriptions({ ...editedDescriptions, [selectedVariant]: value })} multiline={6} autoComplete="off" />
                  <Divider />
                  <Text variant="headingSm" as="h3">SEO Metadata</Text>
                  <TextField label="Meta Title" value={descriptions.metaTitle} onChange={(value) => editedDescriptions && setEditedDescriptions({ ...editedDescriptions, metaTitle: value })} maxLength={60} showCharacterCount autoComplete="off" />
                  <TextField label="Meta Description" value={descriptions.metaDescription} onChange={(value) => editedDescriptions && setEditedDescriptions({ ...editedDescriptions, metaDescription: value })} maxLength={160} showCharacterCount multiline={2} autoComplete="off" />
                  <Text variant="headingSm" as="h3">Suggested Keywords</Text>
                  <InlineStack gap="200" wrap>{descriptions.keywords.map((kw, i) => <Badge key={i}>{kw}</Badge>)}</InlineStack>
                </BlockStack>
              ) : (
                <Box padding="800"><Text variant="bodyMd" as="p" tone="subdued" alignment="center">Select a product and click Generate</Text></Box>
              )}
            </BlockStack>
          </Card>
        </Layout.Section>
      </Layout>
      <Modal open={showPublishModal} onClose={() => setShowPublishModal(false)} title="Publish to Shopify" primaryAction={{ content: "Publish", onAction: handlePublish }} secondaryActions={[{ content: "Cancel", onAction: () => setShowPublishModal(false) }]}>
        <Modal.Section>
          <BlockStack gap="400">
            <Text as="p">This will update your product with the <Text as="span" fontWeight="semibold">{tabs[selectedTab].content}</Text> version.</Text>
            <Checkbox label="Also update SEO metadata" checked={publishSeo} onChange={setPublishSeo} />
            <Banner tone="warning">This will overwrite the current description.</Banner>
          </BlockStack>
        </Modal.Section>
      </Modal>
    </Page>
  );
}
