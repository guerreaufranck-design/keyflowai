import type { ActionFunctionArgs, LoaderFunctionArgs } from "@remix-run/node";
import { json } from "@remix-run/node";
import { useLoaderData, useFetcher } from "@remix-run/react";
import { useState, useCallback } from "react";
import { Page, Layout, Card, BlockStack, Text, Button, Banner, Spinner, InlineStack, Box, IndexTable, Checkbox, Badge, ProgressBar, Modal, useIndexResourceState, Thumbnail, EmptyState } from "@shopify/polaris";
import { ImageIcon, WandIcon } from "@shopify/polaris-icons";
import { authenticate } from "../shopify.server";
import { prisma } from "../lib/db.server";
import { getProducts, updateProduct, productToAIInput, type ShopifyProduct } from "../lib/shopify.server";
import { generateProductDescriptions } from "../lib/gemini.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { admin, session } = await authenticate.admin(request);
  const store = await prisma.store.findUnique({ where: { shopDomain: session.shop } });
  const { products } = await getProducts(admin, { first: 50 });
  const generations = await prisma.generation.findMany({ where: { storeId: store?.id }, select: { productId: true, status: true } });
  const generationMap = new Map(generations.map(g => [g.productId, g.status]));

  return json({
    store,
    products: products.map((p) => ({ id: p.id, title: p.title, image: p.featuredImage?.url || null, status: p.status, hasDescription: Boolean(p.description), generationStatus: generationMap.get(p.id) || null })),
    creditsRemaining: store ? store.creditsLimit - store.creditsUsed : 0,
  });
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const { admin, session } = await authenticate.admin(request);
  const formData = await request.formData();
  const store = await prisma.store.findUnique({ where: { shopDomain: session.shop } });
  if (!store) return json({ error: "Store not found" }, { status: 404 });

  const productIds = JSON.parse(formData.get("productIds") as string) as string[];
  const variant = formData.get("variant") as "short" | "medium" | "long" || "medium";
  const autoPublish = formData.get("autoPublish") === "true";

  if (productIds.length > store.creditsLimit - store.creditsUsed) {
    return json({ error: `Not enough credits. Need ${productIds.length}, have ${store.creditsLimit - store.creditsUsed}` }, { status: 400 });
  }

  const results: Array<{ productId: string; title: string; success: boolean; error?: string }> = [];

  for (const productId of productIds) {
    try {
      const response = await admin.graphql(`query GetProduct($id: ID!) { product(id: $id) { id title description vendor productType tags variants(first: 10) { nodes { id title price sku } } images(first: 5) { nodes { url altText } } } }`, { variables: { id: productId } });
      const data = await response.json();
      const product = data.data.product;
      if (!product) { results.push({ productId, title: "Unknown", success: false, error: "Not found" }); continue; }

      const aiInput = productToAIInput(product as ShopifyProduct);
      const brandVoice = store.brandVoice ? { tone: store.toneStyle || "professional", targetAudience: store.targetAudience || undefined, customInstructions: store.brandVoice } : undefined;
      const descriptions = await generateProductDescriptions(aiInput, brandVoice);

      await prisma.generation.create({ data: { storeId: store.id, productId, productTitle: product.title, inputData: aiInput as any, generatedContent: descriptions as any, status: autoPublish ? "PUBLISHED" : "GENERATED", selectedVariant: variant, publishedAt: autoPublish ? new Date() : null } });

      if (autoPublish) {
        await updateProduct(admin, { id: productId, descriptionHtml: `<p>${descriptions[variant].replace(/\n/g, "</p><p>")}</p>`, seo: { title: descriptions.metaTitle, description: descriptions.metaDescription } });
      }
      results.push({ productId, title: product.title, success: true });
    } catch (error) {
      results.push({ productId, title: "Unknown", success: false, error: error instanceof Error ? error.message : "Error" });
    }
    await new Promise(resolve => setTimeout(resolve, 500));
  }

  const successCount = results.filter(r => r.success).length;
  await prisma.store.update({ where: { id: store.id }, data: { creditsUsed: { increment: successCount } } });

  return json({ success: true, results, summary: { total: productIds.length, successful: successCount, failed: productIds.length - successCount } });
};

export default function BulkGeneratePage() {
  const { products, creditsRemaining } = useLoaderData<typeof loader>();
  const fetcher = useFetcher<any>();
  const [variant, setVariant] = useState<"short" | "medium" | "long">("medium");
  const [autoPublish, setAutoPublish] = useState(false);
  const [showConfirmModal, setShowConfirmModal] = useState(false);
  const isLoading = fetcher.state !== "idle";

  const { selectedResources, allResourcesSelected, handleSelectionChange } = useIndexResourceState(products);

  const handleBulkGenerate = useCallback(() => {
    const formData = new FormData();
    formData.append("intent", "bulkGenerate");
    formData.append("productIds", JSON.stringify(selectedResources));
    formData.append("variant", variant);
    formData.append("autoPublish", autoPublish.toString());
    fetcher.submit(formData, { method: "POST" });
    setShowConfirmModal(false);
  }, [selectedResources, variant, autoPublish, fetcher]);

  const rowMarkup = products.map((product, index) => (
    <IndexTable.Row id={product.id} key={product.id} selected={selectedResources.includes(product.id)} position={index}>
      <IndexTable.Cell>
        <InlineStack gap="400" blockAlign="center">
          <Thumbnail source={product.image || ImageIcon} alt={product.title} size="small" />
          <Text variant="bodyMd" fontWeight="semibold" as="span">{product.title}</Text>
        </InlineStack>
      </IndexTable.Cell>
      <IndexTable.Cell><Badge tone={product.status === "ACTIVE" ? "success" : "info"}>{product.status}</Badge></IndexTable.Cell>
      <IndexTable.Cell><Badge tone={product.hasDescription ? "success" : "warning"}>{product.hasDescription ? "Has description" : "No description"}</Badge></IndexTable.Cell>
      <IndexTable.Cell>{product.generationStatus ? <Badge tone={product.generationStatus === "PUBLISHED" ? "success" : "info"}>{product.generationStatus}</Badge> : "—"}</IndexTable.Cell>
    </IndexTable.Row>
  ));

  return (
    <Page title="Bulk Generate" backAction={{ content: "Dashboard", url: "/app" }} primaryAction={{ content: `Generate ${selectedResources.length} Descriptions`, icon: WandIcon, disabled: selectedResources.length === 0 || isLoading, onAction: () => setShowConfirmModal(true) }}>
      <Layout>
        <Layout.Section>
          <BlockStack gap="500">
            <Banner><p>You have <strong>{creditsRemaining} credits</strong> remaining.</p></Banner>
            {fetcher.data?.success && <Banner tone="success" title="Bulk generation complete!"><p>Generated {fetcher.data.summary.successful} of {fetcher.data.summary.total}.</p></Banner>}
            {fetcher.data?.error && <Banner tone="critical">{fetcher.data.error}</Banner>}
            {isLoading && <Card><BlockStack gap="400"><InlineStack gap="300" blockAlign="center"><Spinner size="small" /><Text variant="bodyMd" as="p">Generating...</Text></InlineStack><ProgressBar progress={50} size="small" /></BlockStack></Card>}
            <Card padding="0">
              {products.length > 0 ? (
                <IndexTable resourceName={{ singular: "product", plural: "products" }} itemCount={products.length} selectedItemsCount={allResourcesSelected ? "All" : selectedResources.length} onSelectionChange={handleSelectionChange} headings={[{ title: "Product" }, { title: "Status" }, { title: "Description" }, { title: "Generated" }]} selectable>{rowMarkup}</IndexTable>
              ) : <EmptyState heading="No products" image="https://cdn.shopify.com/s/files/1/0262/4071/2726/files/emptystate-files.png"><p>Add products to start.</p></EmptyState>}
            </Card>
          </BlockStack>
        </Layout.Section>
        <Layout.Section variant="oneThird">
          <Card>
            <BlockStack gap="400">
              <Text variant="headingMd" as="h2">Options</Text>
              <select value={variant} onChange={(e) => setVariant(e.target.value as any)} style={{ width: "100%", padding: "8px 12px", borderRadius: "8px", border: "1px solid #c4cdd5" }}>
                <option value="short">Short (~50 words)</option>
                <option value="medium">Medium (~100 words)</option>
                <option value="long">Long (~200 words)</option>
              </select>
              <Checkbox label="Auto-publish to Shopify" checked={autoPublish} onChange={setAutoPublish} />
              <Box padding="400" background="bg-surface-secondary" borderRadius="200">
                <BlockStack gap="200">
                  <Text variant="headingSm" as="h3">Summary</Text>
                  <Text variant="bodyMd" as="p">{selectedResources.length} products selected</Text>
                  <Text variant="bodySm" as="p" tone="subdued">Credits needed: {selectedResources.length}</Text>
                </BlockStack>
              </Box>
            </BlockStack>
          </Card>
        </Layout.Section>
      </Layout>
      <Modal open={showConfirmModal} onClose={() => setShowConfirmModal(false)} title="Confirm Bulk Generation" primaryAction={{ content: autoPublish ? "Generate & Publish" : "Generate", onAction: handleBulkGenerate, destructive: autoPublish }} secondaryActions={[{ content: "Cancel", onAction: () => setShowConfirmModal(false) }]}>
        <Modal.Section>
          <BlockStack gap="400">
            <Text as="p">Generate descriptions for <Text as="span" fontWeight="bold">{selectedResources.length} products</Text>.</Text>
            {autoPublish && <Banner tone="warning">Auto-publish enabled. This will overwrite descriptions.</Banner>}
          </BlockStack>
        </Modal.Section>
      </Modal>
    </Page>
  );
}
