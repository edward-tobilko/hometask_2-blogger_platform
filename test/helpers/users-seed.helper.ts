import { DataSource } from 'typeorm';

// * Пользователей сидим SQL-ом: в int-тестах quiz-game нам нужны только id + login, без регистрации / почты / хэша.
export const seedUser = async (
  dataSource: DataSource,
  login: string,
): Promise<string> => {
  const [row] = await dataSource.query<
    {
      id: string;
    }[]
  >(
    `INSERT INTO user_accounts (login, email, password_hash)
           VALUES ($1, $2, 'hash')
           RETURNING id`,
    [login, `${login}@test.com`],
  );

  return row.id;
};
