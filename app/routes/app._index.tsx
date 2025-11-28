import type { LoaderFunctionArgs } from "@remix-run/node";
import { json } from "@remix-run/node";
import { useLoaderData, useNavigate } from "@remix-run/react";
import { Page, Layout, Card, BlockStack, Text, InlineStack, Button, Box, Divider, Banner, Icon, Grid } from "@shopify/polaris";
import { ProductIcon, WandIcon, SettingsIcon, ChartVerticalFilledIcon } from "@shopify/polaris-icons";
import { authenticate } from "../shopify.server";
import { prisma } from "../lib/db.server";
import { getProductsCount } from "../lib/shopify.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { admin, session } = await authenticate.admin(request);
  const shop = session.shop;

  let store = await prisma.store.findUnique({
    where: { shopDomain: shop },
    include: { _count: { select: { generations: true } } },
  });

  if (!store) {
    store = await prisma.store.create({
      data: { shopDomain: shop, shopName: shop.replace(".myshopify.com", "") },
      include: { _count: { select: { generations: true } } },
    });
  }

  const productsCount = await getProductsCount(admin);
  const recentGenerations = await prisma.generation.findMany({
    where: { storeId: store.id },
    orderBy: { createdAt: "desc" },
    take: 5,
  });

  const publishedCount = await prisma.generation.count({
    where: { storeId: store.id, status: "PUBLISHED" },
  });

  return json({
    shop,
    store: { ...store, generationsCount: store._count.generations },
    stats: {
      totalProducts: productsCount,
      generatedDescriptions: store._count.generations,
      publishedDescriptions: publishedCount,
      creditsRemaining: store.creditsLimit - store.creditsUsed,
    },
    recentGenerations,
  });
};

export default function Dashboard() {
  const { store, stats, recentGenerations } = useLoaderData<typeof loader>();
  const navigate = useNavigate();

  return (
    <Page title="Dashboard">
      <BlockStack gap="500">
        <Banner title={`Welcome to KeyFlow-AI, ${store.shopName}!`} tone="info" onDismiss={() => {}}>
          <p>Generate SEO-optimized product descriptions in seconds. You have {stats.creditsRemaining} credits remaining.</p>
        </Banner>

        <Grid>
          <Grid.Cell columnSpan={{ xs: 6, sm: 3, md: 3, lg: 3 }}>
            <Card>
              <BlockStack gap="200">
                <InlineStack align="space-between">
                  <Text variant="bodyMd" as="p" tone="subdued">Total Products</Text>
                  <Icon source={ProductIcon} tone="base" />
                </InlineStack>
                <Text variant="headingXl" as="h3">{stats.totalProducts}</Text>
              </BlockStack>
            </Card>
          </Grid.Cell>
          <Grid.Cell columnSpan={{ xs: 6, sm: 3, md: 3, lg: 3 }}>
            <Card>
              <BlockStack gap="200">
                <InlineStack align="space-between">
                  <Text variant="bodyMd" as="p" tone="subdued">Generated</Text>
                  <Icon source={WandIcon} tone="base" />
                </InlineStack>
                <Text variant="headingXl" as="h3">{stats.generatedDescriptions}</Text>
              </BlockStack>
            </Card>
          </Grid.Cell>
          <Grid.Cell columnSpan={{ xs: 6, sm: 3, md: 3, lg: 3 }}>
            <Card>
              <BlockStack gap="200">
                <InlineStack align="space-between">
                  <Text variant="bodyMd" as="p" tone="subdued">Published</Text>
                  <Icon source={ChartVerticalFilledIcon} tone="success" />
                </InlineStack>
                <Text variant="headingXl" as="h3">{stats.publishedDescriptions}</Text>
              </BlockStack>
            </Card>
          </Grid.Cell>
          <Grid.Cell columnSpan={{ xs: 6, sm: 3, md: 3, lg: 3 }}>
            <Card>
              <BlockStack gap="200">
                <InlineStack align="space-between">
                  <Text variant="bodyMd" as="p" tone="subdued">Credits Left</Text>
                  <Icon source={SettingsIcon} tone="base" />
                </InlineStack>
                <Text variant="headingXl" as="h3">{stats.creditsRemaining}</Text>
              </BlockStack>
            </Card>
          </Grid.Cell>
        </Grid>

        <Layout>
          <Layout.Section variant="oneHalf">
            <Card>
              <BlockStack gap="400">
                <Text variant="headingMd" as="h2">Quick Actions</Text>
                <Divider />
                <BlockStack gap="300">
                  <Button variant="primary" size="large" fullWidth onClick={() => navigate("/app/generate")} icon={WandIcon}>Generate Single Description</Button>
                  <Button size="large" fullWidth onClick={() => navigate("/app/bulk")} icon={ProductIcon}>Bulk Generate (up to 100)</Button>
                  <Button size="large" fullWidth onClick={() => navigate("/app/settings")} icon={SettingsIcon}>Configure Brand Voice</Button>
                </BlockStack>
              </BlockStack>
            </Card>
          </Layout.Section>
          <Layout.Section variant="oneHalf">
            <Card>
              <BlockStack gap="400">
                <Text variant="headingMd" as="h2">Recent Generations</Text>
                <Divider />
                {recentGenerations.length > 0 ? (
                  <BlockStack gap="300">
                    {recentGenerations.map((gen) => (
                      <Box key={gen.id} padding="300" background="bg-surface-secondary" borderRadius="200">
                        <InlineStack align="space-between">
                          <BlockStack gap="100">
                            <Text variant="bodyMd" as="p" fontWeight="semibold">{gen.productTitle}</Text>
                            <Text variant="bodySm" as="p" tone="subdued">{new Date(gen.createdAt).toLocaleDateString()}</Text>
                          </BlockStack>
                          <Text variant="bodySm" as="span" tone={gen.status === "PUBLISHED" ? "success" : "subdued"}>{gen.status}</Text>
                        </InlineStack>
                      </Box>
                    ))}
                  </BlockStack>
                ) : (
                  <Box padding="400">
                    <Text variant="bodyMd" as="p" tone="subdued" alignment="center">No generations yet. Start by generating your first description!</Text>
                  </Box>
                )}
              </BlockStack>
            </Card>
          </Layout.Section>
        </Layout>
      </BlockStack>
    </Page>
  );
}
