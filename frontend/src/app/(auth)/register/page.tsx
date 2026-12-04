"use client";

import { useEffect, useState } from "react";
import api from "@/lib/api";
import Link from "next/link";
import Input from "@/components/ui/Input";
import Button from "@/components/ui/Button";
import { Mail, Lock, User } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";

export default function RegisterPage() {
  const { register } = useAuth();
  
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [isSubmitted, setIsSubmitted] = useState(false);
  const [errors, setErrors] = useState<{ name?: string; email?: string; password?: string }>({});
  const [signupsClosed, setSignupsClosed] = useState(false);

  useEffect(() => {
    api.get("/settings/public").then(({ data }) => setSignupsClosed(data.signupsEnabled === false)).catch(() => {});
  }, []);

  const validate = () => {
    const newErrors: { name?: string; email?: string; password?: string } = {};
    if (name.length < 2) newErrors.name = "Please enter your full name.";
    if (!email.includes("@")) newErrors.email = "Please enter a valid email address.";
    if (password.length < 8) newErrors.password = "Password must be at least 8 characters.";
    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validate()) return;

    setLoading(true);
    try {
      await register(name, email, password);
      setIsSubmitted(true);
    } catch (error) {
      // Error is handled in the store
    } finally {
      setLoading(false);
    }
  };

  if (isSubmitted) {
    return (
      <div className="w-full text-center py-8">
        <div className="mx-auto w-16 h-16 bg-brand-100 rounded-full flex items-center justify-center mb-6">
          <Mail className="h-8 w-8 text-brand-600" />
        </div>
        <h1 className="mb-2 font-display text-3xl font-medium text-[var(--ink)]">Check your email</h1>
        <p className="text-[var(--slate)] mb-8">
          We've sent a verification link to <span className="font-semibold text-[var(--ink)]">{email}</span>. 
          Please click the link to activate your account.
        </p>
        <div className="space-y-4">
          <Link href="/login" className="block">
            <Button variant="outline" className="w-full">
              Return to Login
            </Button>
          </Link>
          <p className="text-xs text-[var(--slate-faint)]">
            Didn't receive the email? Check your spam folder or contact support.
          </p>
        </div>
      </div>
    );
  }

  if (signupsClosed) {
    return (
      <div className="w-full text-center py-8">
        <h1 className="mb-2 font-display text-3xl font-medium text-[var(--ink)]">Sign-ups are closed</h1>
        <p className="text-[var(--slate)] mb-8">We&apos;re not accepting new accounts right now. Please check back later.</p>
        <Link href="/login" className="block">
          <Button variant="outline" className="w-full">Already have an account? Log in</Button>
        </Link>
      </div>
    );
  }

  return (
    <div className="w-full">
      <div className="mb-8 text-center">
        <h1 className="mb-2 font-display text-3xl font-medium text-[var(--ink)]">Create your account</h1>
        <p className="text-[var(--slate)] text-sm">Start with sample docs—cited chat and compare in minutes.</p>
      </div>

      <form onSubmit={handleSubmit} className="space-y-4">
         <Input
          label="Full Name"
          type="text"
          placeholder="Jane Doe"
          icon={<User size={18} />}
          value={name}
          onChange={(e) => setName(e.target.value)}
          error={errors.name}
          required
        />

        <Input
          label="Email address"
          type="email"
          placeholder="you@example.com"
          icon={<Mail size={18} />}
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          error={errors.email}
          required
        />
        
        <Input
          label="Password"
          type="password"
          placeholder="••••••••"
          icon={<Lock size={18} />}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          error={errors.password}
          hint="Must be at least 8 characters long."
          required
        />

        <Button type="submit" className="w-full mt-2" size="lg" loading={loading}>
          Create account
        </Button>

        <p className="text-center text-xs text-[var(--slate)]">
          By creating an account you agree to our{" "}
          <Link href="/terms" className="underline hover:text-[var(--ink)]">Terms of Service</Link> and{" "}
          <Link href="/privacy" className="underline hover:text-[var(--ink)]">Privacy Policy</Link>.
        </p>
      </form>

      <p className="mt-8 text-center text-sm text-[var(--slate)]">
        Already have an account?{" "}
        <Link href="/login" className="font-semibold text-brand-600 hover:text-brand-700 transition-colors">
          Sign in
        </Link>
      </p>
    </div>
  );
}
