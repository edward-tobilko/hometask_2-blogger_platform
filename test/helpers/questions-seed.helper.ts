import { DataSource } from 'typeorm';

// * Вопросы сидим SQL-ом: через use-case-ы пришлось бы делать create + publish на каждый вопрос.
export const seedQuestions = async (
  dataSource: DataSource,
  count: number,
  published = true,
): Promise<string[]> => {
  const rows = await dataSource.query<{ id: string }[]>(
    `INSERT INTO quiz_questions (body, correct_answers, published)
         SELECT 'Question ' || i, '["answer"]'::jsonb, $1
         FROM generate_series(1, $2) AS i
         RETURNING id`,
    [published, count],
  );

  return rows.map((row) => row.id);
};

// ? generate_series(1, N) - возвращает числа от 1 до N. Из каждого числа получается одна строка вопроса, и всё это одним INSERT.
