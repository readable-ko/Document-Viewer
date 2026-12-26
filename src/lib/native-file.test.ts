import assert from 'node:assert/strict';
import { test } from 'node:test';
import { encodePath } from './native-file.ts';

test('주소에서 다른 뜻인 글자가 든 파일 이름도 같은 파일을 가리킨다', () => {
  const path = '/data/user/0/app/cache/incoming/견적서 #2 (100%)?.hwp';
  const url = new URL(`https://localhost/_capacitor_file_${encodePath(path)}`);
  assert.equal(decodeURIComponent(url.pathname), `/_capacitor_file_${path}`);
  assert.equal(url.hash + url.search, '');
});
