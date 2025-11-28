import type { ActionFunctionArgs, LoaderFunctionArgs } from "@remix-run/node";
import { json } from "@remix-run/node";
import { Form, useActionData, useLoaderData } from "@remix-run/react";
import { AppProvider, Page, Card, FormLayout, TextField, Button, Text, Banner, BlockStack } from "@shopify/polaris";
import polarisTranslations from "@shopify/polaris/locales/en.json";
import { login } from "../shopify.server";
import { useState } from "react";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const url = new URL(request.url);
  const errors = { shop: url.searchParams.get("shop") === null ? "Shop parameter required" : undefined };
  return json({ errors, polarisTranslations });
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const formData = await request.formData();
  const shop = formData.get("shop") as string;
  if (!shop) return json({ errors: { shop: "Shop domain is required" } });
  let normalizedShop = shop.trim().toLowerCase();
  if (!normalizedShop.includes(".myshopify.com")) normalizedShop = `${normalizedShop}.myshopify.com`;
  return login({ shop: normalizedShop, request });
};

export default function LoginPage() {
  const { errors: loaderErrors } = useLoaderData<typeof loader>();
  const actionData = useActionData<typeof action>();
  const [shop, setShop] = useState("");
  const errors = actionData?.errors || loaderErrors;

  return (
    <AppProvider i18n={polarisTranslations}>
      <Page>
        <div style={{ maxWidth: "500px", margin: "100px auto", padding: "0 20px" }}>
          <BlockStack gap="600">
            <div style={{ textAlign: "center" }}>
              <Text variant="headingXl" as="h1">KeyFlow-AI</Text>
              <Text variant="bodyLg" as="p" tone="subdued">AI-powered SEO content generation for Shopify</Text>
            </div>
            <Card>
              <Form method="post">
                <FormLayout>
                  {errors?.shop && <Banner tone="critical">{errors.shop}</Banner>}
                  <TextField label="Shop domain" name="shop" type="text" value={shop} onChange={setShop} placeholder="your-store.myshopify.com" autoComplete="off" helpText="Enter your Shopify store domain" />
                  <Button variant="primary" submit fullWidth size="large">Install App</Button>
                </FormLayout>
              </Form>
            </Card>
          </BlockStack>
        </div>
      </Page>
    </AppProvider>
  );
}
