export default function HomePage() {
  return (
    <main className="flex min-h-screen items-center justify-center px-6 py-12">
      <section aria-labelledby="welcome-heading" className="card w-full max-w-lg">
        <h1 id="welcome-heading" className="text-3xl font-bold text-white">
          Welcome to Bridge
        </h1>
        <p className="mt-4 leading-7 text-surface-300">
          Create an account to choose your username and password, or sign in to
          your existing account.
        </p>
        <nav aria-label="Account access" className="mt-8 flex flex-col gap-3 sm:flex-row">
          <a href="/register" className="btn-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand-400">
            Create account
          </a>
          <a href="/login" className="inline-flex items-center justify-center rounded-lg border border-surface-600 px-4 py-2.5 font-medium text-white transition hover:bg-surface-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand-400">
            Sign in
          </a>
        </nav>
      </section>
    </main>
  );
}
