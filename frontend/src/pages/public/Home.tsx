import { Link } from 'react-router-dom';
import {
  ArrowRight,
  BarChart3,
  Boxes,
  Building2,
  Check,
  Pill,
  ScanBarcode,
  ShieldCheck,
  Sparkles,
  Store,
  Truck,
  Warehouse,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import PublicBranches from '@/features/public/PublicBranches';
import PublicCatalog from '@/features/public/PublicCatalog';
import { useGetPublicStatsQuery } from '@/features/public/publicApi';
import { BRAND } from '@/lib/brand';
import { useInView } from '@/hooks/use-in-view';
import Reveal from '@/components/motion/Reveal';
import Parallax from '@/components/motion/Parallax';
import Counter from '@/components/motion/CountUp';
import ScrollProgress from '@/components/motion/ScrollProgress';

const FEATURES = [
  { icon: Store, title: 'Multi-branch', text: 'Every branch manages its own stock, isolated from the others.' },
  { icon: ScanBarcode, title: 'Barcode ready', text: 'Sellers scan items to sell or look up stock in seconds.' },
  { icon: ShieldCheck, title: 'Role-based access', text: 'Super admins, branch admins and sellers each see only what they need.' },
  { icon: Boxes, title: 'Live stock', text: 'Quantities update as sales and deliveries are recorded.' },
];

const TENANTS = [
  { icon: Store, title: 'Retail shops', text: 'Track products, prices and sales across every shop you own.' },
  { icon: Warehouse, title: 'Warehouses', text: 'Control incoming, outgoing and transferred stock in one place.' },
  { icon: Pill, title: 'Pharmacies', text: 'Monitor quantities and spot low stock before it runs out.' },
];

const AI_POINTS = [
  'Demand forecasting from your sales history',
  'Low-stock and overstock alerts before they hurt',
  'Smart reorder suggestions per branch',
  'Ask questions about your inventory in plain language',
];

const STEPS = [
  { title: 'Create your business', text: 'Each business gets its own private workspace (tenant).' },
  { title: 'Add branches and staff', text: 'Assign branch admins and sellers with the right permissions.' },
  { title: 'Let AI do the heavy lifting', text: 'Get forecasts, alerts and reorder suggestions automatically.' },
];

// Heights of the illustrative bars in the dashboard preview (not real data).
const PREVIEW_BARS = [40, 65, 50, 80, 60, 95, 75];

/** Bars that grow up from the bottom when the preview scrolls into view. */
function GrowingBars() {
  const { ref, inView } = useInView<HTMLDivElement>();
  return (
    <div ref={ref} aria-hidden className="mt-3 flex h-32 items-end gap-2 rounded-lg border bg-background p-3">
      {PREVIEW_BARS.map((h, i) => (
        <div
          key={i}
          className="flex-1 origin-bottom rounded-t bg-orange-500/80 transition-[height] duration-700 ease-out motion-reduce:transition-none"
          style={{ height: inView ? `${h}%` : '0%', transitionDelay: `${i * 80}ms` }}
        />
      ))}
    </div>
  );
}

export default function Home() {
  const { data: stats, isLoading: loadingStats, isError: statsFailed } = useGetPublicStatsQuery();

  // Numbers for the counters. Shown only when the real figures have loaded.
  const statItems = stats
    ? [
      { value: stats.branches, label: stats.branches === 1 ? 'Branch' : 'Branches' },
      { value: stats.products, label: stats.products === 1 ? 'Product' : 'Products' },
      { value: stats.units_in_stock, label: 'Items in stock' },
      ...(stats.sales_this_month != null
        ? [{ value: stats.sales_this_month, label: 'Sales this month' }]
        : []),
    ]
    : [];

  return (
    <div className="space-y-24">
      <ScrollProgress />

      {/* Hero: fades in on load */}
      <section className="grid items-center gap-10 py-12 md:grid-cols-2">
        <Reveal className="text-center md:text-left">
          <Badge className="mb-4 bg-orange-100 text-orange-700 hover:bg-orange-100">
            <Sparkles className="mr-1 h-3 w-3" /> {BRAND.name}
          </Badge>
          <h1 className="text-4xl font-bold tracking-tight text-zinc-900 md:text-5xl">
            AI-driven inventory for <span className="text-orange-600">every business and branch</span>
          </h1>
          <p className="mt-4 max-w-xl text-zinc-600 md:mx-0">{BRAND.tagline}</p>
          <div className="mt-8 flex flex-wrap justify-center gap-3 md:justify-start">
            <Button asChild className="bg-orange-600 transition-transform hover:-translate-y-0.5 hover:bg-orange-700">
              <a href="#catalog">
                Browse catalog <ArrowRight className="ml-2 h-4 w-4" />
              </a>
            </Button>
            <Button asChild variant="outline" className="transition-transform hover:-translate-y-0.5">
              <Link to="/login">Staff login</Link>
            </Button>
          </div>
        </Reveal>

        {/* Dashboard preview: the numbers are real, the bars are only an illustration */}
        <Reveal direction="scale" delay={150}>
          <Parallax speed={0.05}>
            <div className="rounded-2xl border bg-muted/40 p-4 shadow-sm">
              <div className="grid grid-cols-3 gap-3">
                {[
                  { label: 'Products', value: stats?.products },
                  { label: 'Branches', value: stats?.branches },
                  { label: 'Items in stock', value: stats?.units_in_stock },
                ].map((t, i) => (
                  <Reveal key={t.label} delay={300 + i * 100} className="rounded-lg border bg-background p-3">
                    <p className="text-xs text-muted-foreground">{t.label}</p>
                    <p className="mt-1 text-xl font-semibold">
                      <Counter value={t.value} loading={loadingStats} />
                    </p>
                  </Reveal>
                ))}
              </div>
              <GrowingBars />
              <Reveal delay={400} className="mt-3 flex items-center gap-2 rounded-lg border bg-orange-50 p-3 text-sm text-orange-800">
                <Sparkles className="h-4 w-4 shrink-0" />
                AI suggests what each branch should reorder, based on its own sales.
              </Reveal>
            </div>
          </Parallax>
        </Reveal>
      </section>

      {/* Who is it for */}
      <section className="text-center">
        <Reveal>
          <h2 className="text-3xl font-semibold tracking-tight">Manage every business in a single system</h2>
          <p className="mt-2 text-muted-foreground">Who is {BRAND.name} suitable for?</p>
        </Reveal>
        <div className="mt-8 grid gap-4 sm:grid-cols-3">
          {TENANTS.map(({ icon: Icon, title, text }, i) => (
            <Reveal key={title} delay={i * 120}>
              <Card className="group h-full transition-all duration-300 hover:-translate-y-1 hover:shadow-lg">
                <CardHeader className="items-center text-center">
                  <span className="mb-2 grid h-12 w-12 place-items-center rounded-xl bg-orange-100 text-orange-600 transition-transform duration-300 group-hover:scale-110">
                    <Icon className="h-6 w-6" />
                  </span>
                  <CardTitle className="text-lg">{title}</CardTitle>
                  <CardDescription>{text}</CardDescription>
                </CardHeader>
              </Card>
            </Reveal>
          ))}
        </div>
      </section>

      {/* Features: cards arrive one after another */}
      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {FEATURES.map(({ icon: Icon, title, text }, i) => (
          <Reveal key={title} delay={i * 100}>
            <Card className="h-full transition-all duration-300 hover:-translate-y-1 hover:shadow-md">
              <CardHeader>
                <span className="mb-2 grid h-10 w-10 place-items-center rounded-lg bg-orange-100 text-orange-600">
                  <Icon className="h-5 w-5" />
                </span>
                <CardTitle className="text-base">{title}</CardTitle>
                <CardDescription>{text}</CardDescription>
              </CardHeader>
            </Card>
          </Reveal>
        ))}
      </section>

      {/* AI: the illustration moves slower than the text as you scroll past it */}
      <section className="grid items-center gap-10 md:grid-cols-2">
        <Reveal direction="left">
          <Parallax speed={0.08}>
            <div className="grid h-64 place-items-center rounded-2xl bg-orange-50">
              <BarChart3 className="h-24 w-24 text-orange-500" />
            </div>
          </Parallax>
        </Reveal>
        <div>
          <Reveal direction="right">
            <h2 className="text-3xl font-semibold tracking-tight">Inventory that thinks ahead</h2>
            <p className="mt-3 text-muted-foreground">
              Stop guessing. Our AI learns from your sales and tells you what to buy, move or discount.
            </p>
          </Reveal>
          <ul className="mt-5 space-y-2">
            {AI_POINTS.map((p, i) => (
              <Reveal key={p} delay={i * 100} direction="right">
                <li className="flex items-start gap-2 text-sm">
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-orange-600" />
                  {p}
                </li>
              </Reveal>
            ))}
          </ul>
          <Reveal delay={400}>
            <Button asChild className="mt-6 bg-orange-600 transition-transform hover:-translate-y-0.5 hover:bg-orange-700">
              <Link to="/about">Learn more</Link>
            </Button>
          </Reveal>
        </div>
      </section>

      {/* Live numbers from the backend. Hidden if they cannot be loaded: no invented figures. */}
      {!statsFailed && (
        <Reveal>
          <section className="rounded-2xl bg-muted/60 px-6 py-10" aria-label="Our numbers">
            {loadingStats ? (
              <div className="grid grid-cols-2 gap-6 md:grid-cols-4">
                {Array.from({ length: 4 }).map((_, i) => (
                  <Skeleton key={i} className="mx-auto h-14 w-28" />
                ))}
              </div>
            ) : (
              <div
                className={
                  statItems.length === 3
                    ? 'grid grid-cols-2 gap-6 text-center md:grid-cols-3'
                    : 'grid grid-cols-2 gap-6 text-center md:grid-cols-4'
                }
              >
                {statItems.map(({ value, label }, i) => (
                  <Reveal key={label} delay={i * 120}>
                    <p className="text-3xl font-bold text-orange-600">
                      <Counter value={value} />
                    </p>
                    <p className="mt-1 text-sm text-muted-foreground">{label}</p>
                  </Reveal>
                ))}
              </div>
            )}
          </section>
        </Reveal>
      )}

      {/* How it works: steps slide in from the left in turn */}
      <section className="text-center">
        <Reveal>
          <h2 className="text-3xl font-semibold tracking-tight">How it works</h2>
        </Reveal>
        <div className="mt-8 grid gap-6 md:grid-cols-3">
          {STEPS.map((s, i) => (
            <Reveal key={s.title} delay={i * 150} direction="left">
              <div className="h-full rounded-xl border p-6 text-left transition-shadow duration-300 hover:shadow-md">
                <span className="grid h-9 w-9 place-items-center rounded-full bg-orange-600 font-semibold text-white">
                  {i + 1}
                </span>
                <h3 className="mt-4 font-semibold">{s.title}</h3>
                <p className="mt-1 text-sm text-muted-foreground">{s.text}</p>
              </div>
            </Reveal>
          ))}
        </div>
      </section>

      {/* Catalog (from the backend) */}
      <section id="catalog" className="scroll-mt-20">
        <Reveal>
          <h2 className="mb-1 text-2xl font-semibold">Catalog</h2>
          <p className="mb-5 text-sm text-muted-foreground">What we sell and whether it is in stock right now.</p>
        </Reveal>
        <Reveal delay={150}>
          <PublicCatalog />
        </Reveal>
      </section>

      {/* Branches (from the backend) */}
      <section id="branches" className="scroll-mt-20">
        <Reveal>
          <h2 className="mb-1 text-2xl font-semibold">Our branches</h2>
          <p className="mb-5 text-sm text-muted-foreground">Visit or call the branch nearest to you.</p>
        </Reveal>
        <Reveal delay={150}>
          <PublicBranches />
        </Reveal>
      </section>

      {/* Final CTA: scales up into place */}
      <Reveal direction="scale">
        <section className="rounded-2xl bg-orange-600 px-6 py-12 text-center text-white">
          <Truck className="mx-auto h-8 w-8" />
          <h2 className="mt-3 text-3xl font-semibold">Ready to take control of your stock?</h2>
          <p className="mx-auto mt-2 max-w-lg text-orange-100">Talk to us and we will set up your business workspace.</p>
          <Button asChild variant="secondary" className="mt-6 transition-transform hover:-translate-y-0.5">
            <Link to="/contact">
              <Building2 className="mr-2 h-4 w-4" /> Contact us
            </Link>
          </Button>
        </section>
      </Reveal>
    </div>
  );
}