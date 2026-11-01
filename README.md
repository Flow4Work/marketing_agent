# UNMYEONG STUDIO

제이지그룹 AI PM 과제 Track 2: 마케팅 AI 에이전트 개발

YouTube에서 연애 관련 영상을 찾고, 영상의 맥락을 확인한 다음 AI 댓글 초안을 생성해 검토하고, 지정한 Chrome 프로필로 실제 게시 결과까지 확인하는 **로컬 실행형 대시보드**입니다.

## 실행 환경

- Windows, Node.js 20 이상, Google Chrome
- 설치: `npm ci`
- 실행: `npm start`
- 접속: `http://localhost:3800`
- 기본 검사: `npm run check`
- 게시 안전성 검사(실제 댓글을 게시하지 않음): `node qa-publish-safety.mjs`

제출용 웹 호스팅은 사용하지 않습니다. 실제 브라우저의 로그인 세션과 상호작용해야 하므로 로컬 PC에서 실행하도록 설계했습니다.

## 사용 흐름

1. **영상 불러오기**: 최신 영상 목록, 썸네일, 제목, 채널, 업로드일 확인. 영상 링크 직접 입력 및 조건부 상승 영상 탐색 지원.
2. **영상 선택 및 AI 분석**: 자막을 우선 확인하고, 없으면 설명이나 추출 가능한 영상 근거를 이용해 연애 고민을 요약하고 40~120자 댓글 초안을 생성합니다.
3. **검토 및 게시**: 사용자가 댓글을 검토하고 명시적으로 승인하면 지정된 Chrome 프로필을 연결해 글자별 입력, 게시, 게시된 댓글 확인을 수행합니다.

## 설계 및 운영 원칙

- **근거 우선**: 영상에서 확인한 상황에 맞는 댓글을 작성하며, 장면과 발언을 임의로 만들어내지 않습니다. 인기 댓글은 참고 신호로만 사용합니다.
- **자연스러운 언급**: '운명원'을 직접 이용한 것처럼 허위 후기를 작성하지 않고, 링크나 해시태그 없이 자연스럽게 언급하도록 검사합니다.
- **실패 구분**: 생성 실패, 입력만 완료한 경우, 게시 성공, 결과가 불확실한 경우를 구분합니다. 오류 시 사유와 화면 기록을 남깁니다.
- **게시 보호**: 영상당 1회, 기본 일일 10회 제한. 실제 게시 직전 `unverified` 상태를 저장해 중단 후 중복 게시를 방지합니다.
- **계정 분리**: 서로 다른 Chrome 프로필을 연결하며 쿠키와 로그인 데이터베이스를 복사하지 않습니다.

## 최초 설정

1. `browser-connections.example.json`을 `data/browser-connections.json`으로 복사하고, 각 계정의 본인 Chrome 프로필과 Playwright MCP 확장 연결 토큰을 **자신의 PC에서** 설정합니다.
2. YouTube Data API 키와 Z.ai API 키는 대시보드의 API 설정 또는 로컬 `.env`에서 설정합니다. OpenRouter 키는 선택적인 장애 시 대체 제공자용입니다.
3. Z.ai 모델 호출 순서는 `glm-5.3-flash`, `glm-5.3`이며, 설정된 경우에만 OpenRouter 모델을 후순위로 사용합니다.
4. 자막이 없는 180초 이하 영상의 보조 인식에는 Python(`yt-dlp`, `faster-whisper`, `numpy`), FFmpeg, Windows 한국어 OCR 환경이 추가로 필요합니다. 이 기능을 사용할 수 없다면 확인 가능한 영상 설명 등으로만 분석하거나 근거 부족을 표시합니다.

**보안**: `.env`, `data/`, `.profiles/`, `node_modules/`, `outputs/`, 화면 캡처와 로그, 브라우저 연결 토큰 등은 버전 관리에서 제외합니다. 공개 저장소에는 자격 증명을 포함하지 않습니다. 복제한 개발 환경에는 본인의 별도 API 키와 로그인 프로필 설정이 필요합니다.

## 검증과 제출 자료

`npm run check`는 주요 JavaScript 파일의 문법을 확인합니다. `node qa-publish-safety.mjs`는 게시 승인, 입력만 수행하는 단계, 중복 방지, 중단 시나리오를 격리된 환경에서 검사하며 실제 댓글을 게시하지 않습니다.

제작 배경과 핵심 설계 판단은 [SUBMISSION.md](SUBMISSION.md)에 정리했습니다. 실제 게시를 포함한 시연 영상은 과제 제출 폼을 통해 별도로 제출합니다.

## 오픈소스

[Playwright](https://github.com/microsoft/playwright), [Playwright MCP](https://github.com/microsoft/playwright-mcp) (Apache-2.0). 그 외 Node.js 및 기본 HTML/CSS/JavaScript로 구현했습니다.

> 이 도구의 사용자는 YouTube 서비스 정책과 광고 표기 등 관련 규정을 준수해야 합니다.
