"use client";

import { useState } from "react";

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";

function GoogleIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 48 48" aria-hidden="true">
      <path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.5 5.4 2.6 13.2l7.9 6.1C12.4 13.6 17.7 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.7c-.6 3-2.3 5.5-4.8 7.2l7.6 5.9c4.4-4.1 7-10.1 7-17.6z" />
      <path fill="#FBBC05" d="M10.5 28.7c-.5-1.4-.8-3-.8-4.7s.3-3.2.8-4.7l-7.9-6.1C.9 16.4 0 20.100 0 24s.9 7.600 2.600 10.800l7.900-6.100z" />
      <path fill="#34A853" d="M24 48c6.500 0 11.900-2.100 15.900-5.800l-7.600-5.900c-2.100 1.400-4.900 2.300-8.300 2.300-6.300 0-11.600-4.100-13.500-9.800l-7.900 6.100C6.500 42.600 14.600 48 24 48z" />
    </svg>
  );
}

export default function LoginPage() {
  const [notice, setNotice] = useState("");

  function handleGoogle() {
    window.location.href = `${API_URL}/auth/google`;
  }

  function handleEmailSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setNotice("Email login is not available. Please use Login with Google.");
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-white px-4 text-neutral-900">
      <div className="w-full max-w-[300px] rounded-lg border border-neutral-200 bg-white px-[34px] py-8 shadow-sm">
        <h1 className="mb-6 text-center text-2xl font-semibold">Login</h1>

        <button
          type="button"
          onClick={handleGoogle}
          className="flex w-full items-center justify-center gap-2 rounded-md bg-[#E3F4E9] py-2.5 text-xs font-medium text-neutral-800 transition hover:bg-[#d3eddc]"
        >
          <GoogleIcon />
          Login with Google
        </button>

        <div className="my-4 flex items-center gap-3">
          <span className="h-px flex-1 bg-neutral-200" />
          <span className="text-[10px] text-neutral-400">or sign up through email</span>
          <span className="h-px flex-1 bg-neutral-200" />
        </div>

        <form onSubmit={handleEmailSubmit} className="space-y-3">
          <input
            type="email"
            placeholder="Email ID"
            className="w-full rounded-md bg-[#F4F6F5] px-3 py-3 text-xs outline-none placeholder:text-neutral-500 focus:ring-1 focus:ring-[#00A844]"
          />
          <input
            type="password"
            placeholder="Password"
            className="w-full rounded-md bg-[#F4F6F5] px-3 py-3 text-xs outline-none placeholder:text-neutral-500 focus:ring-1 focus:ring-[#00A844]"
          />
          {notice && <p className="text-[11px] text-red-600">{notice}</p>}
          <button
            type="submit"
            className="mt-2 w-full rounded-md bg-[#00A844] py-2.5 text-xs font-medium text-white transition hover:bg-[#009439]"
          >
            Login
          </button>
        </form>
      </div>
    </main>
  );
}