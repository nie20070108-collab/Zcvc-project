/** Public contracts: never include correct choices in a participant question. */
export type Id = string;
export type QuestionType = 'SINGLE' | 'MULTIPLE' | 'TRUE_FALSE';
export type AdminRole = 'SUPER_ADMIN' | 'CONTENT_ADMIN' | 'QUIZ_ADMIN';

export interface ApiError {
  error: { code: string; message: string; requestId: string };
}

export interface Page<T> {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
}

export interface PublicOption {
  id: Id;
  text: string;
}

export interface PublicQuestion {
  id: Id;
  type: QuestionType;
  text: string;
  options: PublicOption[];
  score: number;
}

export interface StartAttemptRequest {
  name: string;
  phone: string;
  idempotencyKey: string;
}

export interface SaveAnswerRequest {
  questionId: Id;
  selectedOptionIds: Id[];
  revision: number;
}

export interface AttemptView {
  id: Id;
  competitionId: Id;
  status: 'IN_PROGRESS' | 'SUBMITTED' | 'EXPIRED';
  startedAt: string;
  deadlineAt: string;
  serverTime: string;
  revision: number;
  questions: PublicQuestion[];
  answers: Array<{ questionId: Id; selectedOptionIds: Id[] }>;
}
