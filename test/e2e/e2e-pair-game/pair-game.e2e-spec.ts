import { randomUUID } from 'node:crypto';
import { HttpStatus, INestApplication } from '@nestjs/common';
import { Server } from 'http';
import request from 'supertest';

import { initSettings } from 'test/helpers/init-settings.helper';
import { deleteAllData } from 'test/helpers/delete-all-date.helper';
import { UserTestManager } from 'test/helpers/users-test-manager.helper';
import { BadRequestError } from 'test/utils/bad-request-error.util';
import { GLOBAL_PREFIX } from 'src/setup/global-prefix.setup';
import { API_ROUTES } from 'src/core/constants/api-routes.constants';

describe('Pair game — GET /pairs/:id', () => {
  let app: INestApplication;
  let httpServer: Server;
  let userTestManager: UserTestManager;

  let accessToken: string;

  const pairsPath = `/${GLOBAL_PREFIX}/${API_ROUTES.pairQuizGame}`;

  beforeAll(async () => {
    const result = await initSettings();

    app = result.app;
    httpServer = result.httpServer;
    userTestManager = result.userTestManager;
  });

  afterAll(async () => await app.close());

  beforeEach(async () => {
    await deleteAllData(app);

    const { login, password } =
      await userTestManager.getRegisteredAndConfirmedUser();

    ({ accessToken } = await userTestManager.login({
      loginOrEmail: login,
      password,
    }));
  });

  it('status 400 - if id has invalid uuid format', async () => {
    const response = await request(httpServer)
      .get(`${pairsPath}/not-a-uuid`)
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(HttpStatus.BAD_REQUEST);

    expect(response.body).toEqual<BadRequestError>({
      errorsMessages: [{ message: expect.any(String), field: 'id' }],
    });
  });

  it('status 404 - if id is a valid uuid but game does not exist', async () => {
    await request(httpServer)
      .get(`${pairsPath}/${randomUUID()}`)
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(HttpStatus.NOT_FOUND); // валидный uuid проходит pipe и доходит до handler-а;
  });
});
