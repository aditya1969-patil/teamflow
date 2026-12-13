import { Link } from 'react-router-dom';
import { ArrowRight, BarChart3, Bell, CalendarDays, Check, KanbanSquare, Users, Zap } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ThemeToggle } from '@/components/ThemeToggle';
import { Badge } from '@/components/ui/badge';
import { Logo } from '@/components/Logo';

const features = [
  { icon: KanbanSquare, title: 'Kanban boards', desc: 'Drag-and-drop boards with priorities, labels, due dates and subtasks.' },
  { icon: Users, title: 'Team collaboration', desc: 'Invite teammates, assign work, and discuss with comments and mentions.' },
  { icon: CalendarDays, title: 'Calendar view', desc: 'See deadlines across projects and spot overdue work at a glance.' },
  { icon: BarChart3, title: 'Analytics', desc: 'Completion trends, workload balance, and status breakdowns.' },
  { icon: Bell, title: 'Real-time updates', desc: 'Live board updates and notifications over WebSockets.' },
  { icon: Zap, title: 'Fast & focused', desc: 'A clean interface that stays out of your way so work ships faster.' },
];
function BoardMock() {
  const cols = [
    { label: 'To Do', color: 'bg-slate-400', cards: [{ t: 'Design onboarding flow', p: 'High' }, { t: 'Write API docs', p: 'Medium' }] },
    { label: 'In Progress', color: 'bg-indigo-500', cards: [{ t: 'Build Kanban board', p: 'Urgent' }, { t: 'Auth with refresh tokens', p: 'High' }] },
    { label: 'Review', color: 'bg-amber-500', cards: [{ t: 'Notification system', p: 'Medium' }] },
    { label: 'Done', color: 'bg-emerald-500', cards: [{ t: 'Project setup', p: 'Low' }, { t: 'Database schema', p: 'High' }] },
  ];
  return (
    <div className="rounded-xl border bg-card shadow-2xl p-4 text-left" aria-hidden="true">
      <div className="flex items-center justify-between border-b pb-3 mb-3"><span className="font-semibold text-sm">Product Launch</span><Badge variant="secondary">4 members</Badge></div>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {cols.map((c) => (
          <div key={c.label} className="rounded-lg bg-muted/60 p-2">
            <p className="flex items-center gap-1.5 text-xs font-semibold mb-2"><span className={`h-2 w-2 rounded-full ${c.color}`} />{c.label}</p>
            <div className="space-y-2">{c.cards.map((card) => <div key={card.t} className="rounded-md border bg-card p-2 shadow-xs"><p className="text-xs font-medium">{card.t}</p><span className="mt-1 inline-block rounded-full bg-indigo-100 text-indigo-700 dark:bg-indigo-900/40 dark:text-indigo-300 px-1.5 py-0.5 text-[10px] font-semibold">{card.p}</span></div>)}</div>
          </div>
        ))}
      </div>
    </div>
  );
}
export function LandingPage() {
  return (
    <div className="min-h-screen bg-background">
      <header className="sticky top-0 z-40 border-b bg-background/95 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4">
          <Link to="/" aria-label="TeamFlow home"><Logo /></Link>
          <div className="flex items-center gap-2"><ThemeToggle /><Button variant="ghost" asChild><Link to="/login">Log in</Link></Button><Button asChild><Link to="/register">Get started</Link></Button></div>
        </div>
      </header>
      <main>
        <section className="mx-auto max-w-6xl px-4 pt-16 pb-12 text-center">
          <Badge variant="secondary" className="mb-4">Team project management, simplified</Badge>
          <h1 className="text-4xl md:text-6xl font-extrabold tracking-tight">Ship projects together,<br /><span className="text-primary">without the chaos</span></h1>
          <p className="mx-auto mt-5 max-w-2xl text-lg text-muted-foreground">TeamFlow gives your team boards, calendars, analytics and real-time updates in one clean workspace — so everyone knows what to do next.</p>
          <div className="mt-8 flex flex-wrap justify-center gap-3"><Button size="lg" asChild><Link to="/register">Start free <ArrowRight className="h-4 w-4" /></Link></Button><Button size="lg" variant="outline" asChild><Link to="/login">Try the demo</Link></Button></div>
          <div className="mt-12"><BoardMock /></div>
        </section>
        <section className="mx-auto max-w-6xl px-4 py-16">
          <h2 className="text-center text-3xl font-bold">Everything your team needs</h2>
          <p className="mt-3 text-center text-muted-foreground">One workspace for planning, tracking, and delivering.</p>
          <div className="mt-10 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {features.map(({ icon: Icon, title, desc }) => (
              <div key={title} className="rounded-lg border bg-card p-6 shadow-xs"><span className="flex h-10 w-10 items-center justify-center rounded-md bg-primary/10 text-primary"><Icon className="h-5 w-5" /></span><h3 className="mt-4 font-semibold">{title}</h3><p className="mt-1.5 text-sm text-muted-foreground">{desc}</p></div>
            ))}
          </div>
        </section>
        <section className="mx-auto max-w-6xl px-4 py-16">
          <h2 className="text-center text-3xl font-bold">Simple pricing</h2>
          <p className="mt-3 text-center text-muted-foreground">Start free. Upgrade when your team outgrows Starter — prices in INR, matching in-app billing.</p>
          <div className="mt-10 grid gap-6 md:grid-cols-3">
            {[
              { n: 'Starter', p: '₹0', suffix: 'forever', cta: 'Start free', href: '/register', f: ['3 projects', 'Up to 5 people', 'Kanban boards'] },
              { n: 'Pro', p: '₹649', suffix: '/user/mo', cta: 'Upgrade to Pro', href: '/register', f: ['Unlimited projects', 'Unlimited members', 'Analytics & calendar', 'File attachments'], hot: true },
              { n: 'Enterprise', p: 'Custom', suffix: '', cta: 'Contact sales', href: 'mailto:adityapatil9355@gmail.com?subject=TeamFlow%20Enterprise', f: ['SSO & audit logs', 'Priority support', 'Custom retention']},
            ].map((plan) => (
              <div key={plan.n} className={`flex flex-col rounded-lg border bg-card p-6 shadow-xs ${plan.hot ? 'ring-2 ring-primary' : ''}`}>
                {plan.hot && <Badge className="mb-3 self-start">Most popular</Badge>}
                <h3 className="font-semibold">{plan.n}</h3><p className="mt-2 text-3xl font-bold">{plan.p}{plan.suffix ? <span className="text-sm font-normal text-muted-foreground"> {plan.suffix}</span> : null}</p>
                <ul className="mt-4 flex-1 space-y-2">{plan.f.map((f) => <li key={f} className="flex gap-2 text-sm"><Check className="h-4 w-4 text-primary shrink-0" />{f}</li>)}</ul>
                <Button className="mt-6 w-full" variant={plan.hot ? 'default' : 'outline'} asChild>
                  {plan.href.startsWith('mailto:') ? <a href={plan.href}>{plan.cta}</a> : <Link to={plan.href}>{plan.cta}</Link>}
                </Button>
              </div>
            ))}
          </div>
        </section>
        <section className="bg-primary text-primary-foreground"><div className="mx-auto max-w-6xl px-4 py-16 text-center"><h2 className="text-3xl font-bold">Ready to get your team in flow?</h2><p className="mt-3 opacity-90">Create your workspace in under a minute.</p><Button size="lg" variant="secondary" className="mt-6" asChild><Link to="/register">Create free workspace <ArrowRight className="h-4 w-4" /></Link></Button></div></section>
      </main>
      <footer className="border-t"><div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-3 px-4 py-6 text-sm text-muted-foreground sm:flex-row"><Logo imgClassName="h-7 w-7" wordmarkClassName="text-base text-foreground" /><span>Built for teams that ship.</span></div></footer>
    </div>
  );
}
