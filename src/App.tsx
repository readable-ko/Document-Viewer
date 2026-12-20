import { useEffect } from 'react';
import { listenForBackButton } from '@/app/back-button';
import { listenForIncomingFiles } from '@/app/incoming';
import { useDocStore } from '@/app/store';
import { HomeScreen } from '@/screens/HomeScreen';
import { ViewerScreen } from '@/screens/ViewerScreen';

export default function App() {
  const doc = useDocStore((s) => s.doc);

  // 안드로이드에서 다른 앱이 넘긴 문서를 받고, 뒤로 버튼을 처리한다. 브라우저에서는 아무것도 하지 않는다
  useEffect(() => {
    let stop = () => {};
    let alive = true;
    void Promise.all([
      listenForIncomingFiles(({ message }) => useDocStore.getState().setNotice(`문서를 열지 못했어요: ${message}`)),
      listenForBackButton(),
    ]).then((unlisteners) => {
      const unlistenAll = () => unlisteners.forEach((unlisten) => unlisten());
      if (alive) stop = unlistenAll;
      else unlistenAll();
    });
    return () => {
      alive = false;
      stop();
    };
  }, []);

  // 문서가 바뀌면 뷰어를 새로 만든다. 렌더러 선택 같은 화면 상태가 앞 문서에서 넘어오지 않게 한다
  return doc ? <ViewerScreen key={doc.id} doc={doc} /> : <HomeScreen />;
}
