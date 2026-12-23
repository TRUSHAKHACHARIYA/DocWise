import { useState } from "react";
import api from "@/lib/api";
import { toast } from "@/store/toastStore";

export function useBilling() {
  const [isLoading, setIsLoading] = useState(false);

  const createCheckoutSession = async (payload: {
    planId: "STARTER" | "PRO";
    paymentToken: string;
    firstName: string;
    lastName: string;
    email: string;
  }) => {
    setIsLoading(true);
    try {
      const response = await api.post("/billing/create-checkout", payload);
      if (!response.data?.success) {
        throw new Error(response.data?.error || "Unable to activate plan.");
      }
      toast.success("Plan updated", "Your subscription is now active.");
      if (typeof window !== "undefined") {
        window.location.href = "/dashboard?billing_success=true";
      }
    } catch (err: any) {
      toast.error("Payment failed", err.response?.data?.error || "Failed to process payment. Please try again.");
      throw err;
    } finally {
      setIsLoading(false);
    }
  };

  const openCustomerPortal = async () => {
    setIsLoading(true);
    try {
      const response = await api.post("/billing/portal");
      if (!response.data?.success) {
        throw new Error(response.data?.error || "Unable to update subscription.");
      }
      toast.success("Subscription cancelled", "You are now on the Free plan.");
      if (typeof window !== "undefined") {
        window.location.href = "/billing";
      }
    } catch (err: any) {
      toast.error("Error", err.response?.data?.error || "Failed to update subscription.");
    } finally {
      setIsLoading(false);
    }
  };

  return {
    createCheckoutSession,
    openCustomerPortal,
    isLoading,
  };
}
