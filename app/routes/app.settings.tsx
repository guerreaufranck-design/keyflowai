import type { ActionFunctionArgs, LoaderFunctionArgs } from "@remix-run/node";
import { json } from "@remix-run/node";
import { useLoaderData, useFetcher } from "@remix-run/react";
import { useState, useCallback, useEffect } from "react";
import { Page, Layout, Card, BlockStack, Text, Button, TextField, Select, Banner, Divider, Box, InlineStack, Badge } from "@shopify/polaris";
import { authenticate } from "../shopify.server";
import { prisma } from "../lib/db.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const store = await prisma.store.findUnique({ where: { shopDomain: session.shop } });
  return json({
    store: store ? { shopName: store.shopName, brandVoice: store.brandVoice || "", targetAudience: store.targetAudience || "", toneStyle: store.toneStyle || "professional", plan: store.plan, creditsUsed: store.creditsUsed, creditsLimit: store.creditsLimit } : null,
  });
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const formData = await request.formData();
  await prisma.store.update({
    where: { shopDomain: session.shop },
    data: { brandVoice: formData.get("brandVoice") as string, targetAudience: formData.get("targetAudience") as string, toneStyle: formData.get("toneStyle") as string },
  });
  return json({ success: true, message: "Settings saved!" });
};

export default function SettingsPage() {
  const { store } = useLoaderData<typeof loader>();
  const fetcher = useFetcher<any>();
  const [brandVoice, setBrandVoice] = useState(store?.brandVoice || "");
  const [targetAudience, setTargetAudience] = useState(store?.targetAudience || "");
  const [toneStyle, setToneStyle] = useState(store?.toneStyle || "professional");
  const [hasChanges, setHasChanges] = useState(false);
  const isLoading = fetcher.state !== "idle";

  useEffect(() => {
    setHasChanges(brandVoice !== (store?.brandVoice || "") || targetAudience !== (store?.targetAudience || "") || toneStyle !== (store?.toneStyle || "professional"));
  }, [brandVoice, targetAudience, toneStyle, store]);

  const handleSave = useCallback(() => {
    const formData = new FormData();
    formData.append("brandVoice", brandVoice);
    formData.append("targetAudience", targetAudience);
    formData.append("toneStyle", toneStyle);
    fetcher.submit(formData, { method: "POST" });
  }, [brandVoice, targetAudience, toneStyle, fetcher]);

  const toneOptions = [
    { label: "Professional", value: "professional" },
    { label: "Casual & Friendly", value: "casual" },
    { label: "Luxury & Sophisticated", value: "luxury" },
    { label: "Playful & Fun", value: "playful" },
    { label: "Technical & Detailed", value: "technical" },
    { label: "Minimalist & Clean", value: "minimalist" },
  ];

  return (
    <Page title="Settings" backAction={{ content: "Dashboard", url: "/app" }} primaryAction={{ content: "Save Settings", disabled: !hasChanges || isLoading, loading: isLoading, onAction: handleSave }}>
      <Layout>
        <Layout.Section>
          <BlockStack gap="500">
            {fetcher.data?.success && <Banner tone="success">{fetcher.data.message}</Banner>}
            <Card>
              <BlockStack gap="400">
                <Text variant="headingMd" as="h2">Brand Voice</Text>
                <Divider />
                <Select label="Tone Style" options={toneOptions} value={toneStyle} onChange={setToneStyle} />
                <TextField label="Target Audience" value={targetAudience} onChange={setTargetAudience} placeholder="Young professionals aged 25-35..." autoComplete="off" />
                <TextField label="Custom Instructions" value={brandVoice} onChange={setBrandVoice} multiline={4} placeholder="We're a family-owned business..." autoComplete="off" />
              </BlockStack>
            </Card>
          </BlockStack>
        </Layout.Section>
        <Layout.Section variant="oneThird">
          <BlockStack gap="400">
            <Card>
              <BlockStack gap="400">
                <Text variant="headingMd" as="h2">Account</Text>
                <InlineStack align="space-between"><Text variant="bodyMd" as="p">Store</Text><Text variant="bodyMd" as="p" fontWeight="semibold">{store?.shopName}</Text></InlineStack>
                <InlineStack align="space-between"><Text variant="bodyMd" as="p">Plan</Text><Badge tone={store?.plan === "free" ? "info" : "success"}>{store?.plan || "Free"}</Badge></InlineStack>
              </BlockStack>
            </Card>
            <Card>
              <BlockStack gap="400">
                <Text variant="headingMd" as="h2">Usage</Text>
                <Box padding="400" background="bg-surface-secondary" borderRadius="200">
                  <BlockStack gap="200">
                    <InlineStack align="space-between"><Text variant="bodyMd" as="p">Credits</Text><Text variant="headingMd" as="p">{store?.creditsUsed || 0} / {store?.creditsLimit || 100}</Text></InlineStack>
                    <div style={{ width: "100%", height: "8px", backgroundColor: "#e4e5e7", borderRadius: "4px" }}>
                      <div style={{ width: `${((store?.creditsUsed || 0) / (store?.creditsLimit || 100)) * 100}%`, height: "100%", backgroundColor: "#008060", borderRadius: "4px" }} />
                    </div>
                  </BlockStack>
                </Box>
                <Button fullWidth>Upgrade Plan</Button>
              </BlockStack>
            </Card>
          </BlockStack>
        </Layout.Section>
      </Layout>
    </Page>
  );
}
