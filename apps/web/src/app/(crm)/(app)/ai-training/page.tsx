'use client';

import Link from 'next/link';
import { useRef, useState } from 'react';
import { Settings } from 'lucide-react';
import { api } from '@/lib/api';
import { useApiQuery } from '@/lib/hooks';
import { useI18n } from '@/lib/i18n';
import { useToast } from '@/components/toast';
import { PageHeader } from '@/components/layout/page-header';
import { Badge, Button, Card, CardHeader, ErrorState, Field, Input, Skeleton, Textarea } from '@/components/ui';

interface Question {
  id: string;
  question: string;
  answer: string | null;
  ai: boolean;
}

interface Turn {
  role: 'user' | 'assistant';
  content: string;
  handoff?: boolean;
}

export default function BotTrainingPage() {
  const { t, tMsg } = useI18n();
  const toast = useToast();
  const { data: questions, loading, error } = useApiQuery<Question[]>('/ai-assistant/questions');
  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState('');
  const [teaching, setTeaching] = useState(false);
  const [chat, setChat] = useState<Turn[]>([]);
  const [text, setText] = useState('');
  const [asking, setAsking] = useState(false);
  const form = useRef<HTMLDivElement>(null);

  const fail = (err: unknown) => toast.error(t('common.tryAgain'), tMsg(err instanceof Error ? err.message : null));

  const teach = async (e: React.FormEvent) => {
    e.preventDefault();
    setTeaching(true);
    try {
      const res = await api.post('/ai-assistant/qa', { question: question.trim(), answer: answer.trim() });
      toast.success(tMsg(res.message));
      setQuestion('');
      setAnswer('');
    } catch (err) {
      fail(err);
    } finally {
      setTeaching(false);
    }
  };

  const ask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!text.trim() || asking) return;
    const next: Turn[] = [...chat, { role: 'user', content: text.trim() }];
    setChat(next);
    setText('');
    setAsking(true);
    try {
      let recent = next.slice(-19);
      if (recent[0]?.role === 'assistant') recent = recent.slice(1);
      const res = await api.post<{ reply: string; handoff: boolean }>('/ai-assistant/test', {
        messages: recent.map(({ role, content }) => ({ role, content })),
      });
      setChat([...next, { role: 'assistant', content: res.data.reply, handoff: res.data.handoff }]);
    } catch (err) {
      setChat(chat);
      setText(next[next.length - 1]!.content);
      fail(err);
    } finally {
      setAsking(false);
    }
  };

  /** Puts a question into the form so the admin writes the right answer. */
  const correct = (q: string, a: string) => {
    setQuestion(q.slice(0, 1000));
    setAnswer(a.slice(0, 3000));
    form.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  return (
    <div>
      <PageHeader title={t('nav.aiTraining')} description={t('train.subtitle')} />
      <Link href="/settings/ai" className="mb-4 inline-flex items-center gap-1.5 text-sm font-medium text-gray-700 hover:text-gray-900">
        <Settings className="h-4 w-4" /> {t('train.files')}
      </Link>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div ref={form}>
          <Card>
            <CardHeader title={t('train.qa')} />
            <form onSubmit={(e) => void teach(e)} className="space-y-3 px-5 pb-5">
              <Field label={t('train.question')}>
                <Input value={question} maxLength={1000} onChange={(e) => setQuestion(e.target.value)} />
              </Field>
              <Field label={t('train.answer')}>
                <Textarea rows={6} value={answer} maxLength={3000} onChange={(e) => setAnswer(e.target.value)} />
              </Field>
              <div className="flex justify-end">
                <Button type="submit" loading={teaching} disabled={question.trim().length < 2 || answer.trim().length < 2}>{t('train.teach')}</Button>
              </div>
            </form>
          </Card>
        </div>

        <Card>
          <CardHeader
            title={t('train.test')}
            subtitle={t('train.testHint')}
            action={chat.length ? <Button variant="secondary" size="sm" onClick={() => setChat([])} disabled={asking}>{t('train.clear')}</Button> : undefined}
          />
          <div className="space-y-3 px-5 pb-5">
            <div className="max-h-80 min-h-32 space-y-2 overflow-y-auto rounded-xl bg-gray-50 p-3">
              {chat.map((m, i) => (
                <div key={i} className={m.role === 'user' ? 'flex justify-end' : 'flex justify-start'}>
                  <div className={`max-w-[85%] rounded-2xl px-3.5 py-2 text-sm ${m.role === 'user' ? 'bg-primary text-primary-fg' : 'bg-card text-gray-900'}`}>
                    <p className="whitespace-pre-wrap break-words">{m.content}</p>
                    {m.handoff ? <Badge color="blue">{t('train.handoff')}</Badge> : null}
                  </div>
                </div>
              ))}
              {asking ? <p className="text-sm text-gray-400">…</p> : null}
            </div>
            <form onSubmit={(e) => void ask(e)} className="flex gap-2">
              <Input value={text} maxLength={4000} onChange={(e) => setText(e.target.value)} />
              <Button type="submit" loading={asking} disabled={!text.trim()}>{t('train.send')}</Button>
            </form>
          </div>
        </Card>
      </div>

      <Card className="mt-4">
        <CardHeader title={t('train.recent')} />
        <div className="px-5 pb-5">
          {loading && !questions ? (
            <Skeleton className="h-32" />
          ) : error ? (
            <ErrorState message={error} />
          ) : !questions?.length ? (
            <p className="text-sm text-gray-500">{t('train.empty')}</p>
          ) : (
            <ul className="divide-y divide-gray-100">
              {questions.map((q) => (
                <li key={q.id} className="flex items-start gap-3 py-3">
                  <div className="min-w-0 flex-1">
                    <p className="break-words text-sm font-medium text-gray-900">{q.question}</p>
                    <p className="mt-1 break-words text-sm text-gray-500">
                      {q.ai ? 'AI · ' : ''}
                      {q.answer ?? t('train.noAnswer')}
                    </p>
                  </div>
                  <Button variant="secondary" size="sm" onClick={() => correct(q.question, q.answer ?? '')}>{t('train.fix')}</Button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </Card>
    </div>
  );
}
