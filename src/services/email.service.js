import { Resend } from "resend";

let resendClient = null;

function getResendClient() {
  if (resendClient) return resendClient;
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) {
    throw new Error("RESEND_API_KEY is missing");
  }
  resendClient = new Resend(apiKey);
  return resendClient;
}

export const sendPriceAlertEmail = async ({
  userEmail,
  productName,
  targetPrice,
  currentPrice,
}) => {
  try {
    const resend = getResendClient();
    const fromEmail = process.env.FROM_EMAIL || "onboarding@resend.dev";
    const fromName = process.env.FROM_NAME || "StoreNova";
    const frontendUrl = (
      process.env.FRONTEND_URL || "https://my-e-commerce-green.vercel.app"
    ).replace(/\/+$/, "");

    const response = await resend.emails.send({
      from: `${fromName} <${fromEmail}>`,
      to: userEmail,
      subject: `StoreNova Price Alert: ${productName} dropped below your target!`,
      html: `
        <div style="font-family: Arial, sans-serif; padding: 20px; background-color: #f5f5f5;">
          <div style="max-width: 600px; margin: 0 auto; background-color: white; padding: 20px; border-radius: 8px;">
            <h2 style="color: #333;">StoreNova Price Alert</h2>
            <p style="color: #666; font-size: 16px;">
              Great news! <strong>${productName}</strong> has dropped to your target price.
            </p>
            <div style="background-color: #f0f0f0; padding: 15px; border-radius: 5px; margin: 20px 0;">
              <p style="margin: 10px 0; color: #666;">
                <span style="display: inline-block; width: 120px;">Current Price:</span>
                <strong style="color: #27ae60; font-size: 18px;">Rs ${currentPrice.toFixed(2)}</strong>
              </p>
              <p style="margin: 10px 0; color: #666;">
                <span style="display: inline-block; width: 120px;">Your Target:</span>
                <strong style="color: #2980b9; font-size: 18px;">Rs ${targetPrice.toFixed(2)}</strong>
              </p>
              <p style="margin: 10px 0; color: #27ae60; font-weight: bold;">
                You're saving Rs ${(targetPrice - currentPrice).toFixed(2)}!
              </p>
            </div>
            <p style="color: #666; margin: 20px 0;">
              Check the product now before the price changes again.
            </p>
            <a href="${frontendUrl}/products"
               style="display: inline-block; background-color: #e4572e; color: white; padding: 12px 24px; text-decoration: none; border-radius: 5px; margin-top: 10px;">
              View on StoreNova
            </a>
            <hr style="border: none; border-top: 1px solid #ddd; margin: 20px 0;">
            <p style="color: #999; font-size: 12px;">
              This is an automated alert from StoreNova. You received this email because you set a price alert for this product.
            </p>
          </div>
        </div>
      `,
    });

    return { success: true, messageId: response.id };
  } catch (error) {
    console.error("Error sending email:", error);
    throw new Error(`Failed to send email: ${error.message}`);
  }
};
