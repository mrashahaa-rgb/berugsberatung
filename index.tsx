
import { translations, quizQuestions, professions } from './data';
import { GoogleGenAI, Type } from "@google/genai";
import { marked } from 'marked';
import './index.css';

// HELPER: Get AI Client
const getAIClient = () => {
    return new GoogleGenAI({ apiKey: process.env.API_KEY });
};

// Helper: Wait function for retries
const wait = (ms) => new Promise(resolve => setTimeout(resolve, ms));

// --- SMART CACHING SYSTEM START ---
const CACHE_PREFIX = 'app_cache_v2_';
const CACHE_TTL = 24 * 60 * 60 * 1000; // 24 Hours Cache

const getCachedData = (key) => {
    try {
        const item = localStorage.getItem(CACHE_PREFIX + key);
        if (!item) return null;
        
        const { timestamp, payload } = JSON.parse(item);
        const now = Date.now();
        
        if (now - timestamp > CACHE_TTL) {
            localStorage.removeItem(CACHE_PREFIX + key);
            return null;
        }
        return payload;
    } catch (e) {
        console.warn("Cache read error:", e);
        return null;
    }
};

const setCachedData = (key, payload) => {
    try {
        const entry = { timestamp: Date.now(), payload };
        localStorage.setItem(CACHE_PREFIX + key, JSON.stringify(entry));
    } catch (e) {
        // If storage is full, clear old cache items
        try {
            localStorage.clear(); 
            const entry = { timestamp: Date.now(), payload };
            localStorage.setItem(CACHE_PREFIX + key, JSON.stringify(entry));
        } catch (innerE) {
            console.warn("Cache write failed:", innerE);
        }
    }
};
// --- SMART CACHING SYSTEM END ---

const root = document.getElementById('root');
const headerTitle = document.getElementById('header-title');
const footerText = document.getElementById('footer-text');
const langSwitcherContainer = document.getElementById('lang-switcher');
const headerActionsContainer = document.getElementById('header-actions');

// 1. Define the Initial State
const initialState = {
  currentView: 'welcome',
  viewHistory: ['welcome'],
  currentLanguage: localStorage.getItem('preferredLanguage') || 'de',
  currentQuestionIndex: 0,
  userName: '',
  userAge: '',
  userAnswers: [], 
  userAnswersMap: {}, 
  professionsSearchTerm: '',
  professionsCurrentPage: 1,
  professionsAIState: {
    isLoading: false,
    results: null,
    error: null,
  },
  savedResults: {
    isLoading: false,
    data: [],
    error: null,
  },
  jobSearchState: {
    isLoading: false,
    results: null,
    error: null,
    sources: [],
    lastSearchTimestamp: 0,
    isFallback: false,
  },
  praktikumSearchState: {
    isLoadingCompany: false,
    isLoadingEmail: false,
    companyList: [],
    selectedCompany: null,
    generatedEmail: null,
    error: null,
    internshipType: '',
    field: '',
    location: '',
  },
  resumeState: {
    fullName: '',
    jobTitle: '',
    email: '',
    phone: '',
    address: '',
    summary: '',
    skills: '',
    photo: null, 
    selectedTemplate: 'modern',
    experience: [{ id: Date.now(), company: '', position: '', startDate: '', endDate: '', description: '' }],
    education: [{ id: Date.now(), school: '', degree: '', startDate: '', endDate: '' }],
    isOptimizing: false,
    isEnhancingPhoto: false,
  },
  isAdminAuthenticated: false,
  loginError: null,
  activeReport: null,
  isNewReport: false,
  generationError: null,
  loadingMessage: null,
};

// 2. Create the Reducer Function
const appReducer = (state, action) => {
  switch (action.type) {
    case 'NAVIGATE_TO':
      return {
        ...state,
        currentView: action.payload,
        viewHistory: [...state.viewHistory, action.payload],
        generationError: null,
      };
    case 'NAVIGATE_BACK': {
      if (state.viewHistory.length <= 1) {
        return { ...state, currentView: 'welcome', viewHistory: ['welcome'] };
      }
      const newHistory = [...state.viewHistory];
      newHistory.pop();
      return {
        ...state,
        currentView: newHistory[newHistory.length - 1],
        viewHistory: newHistory,
        generationError: null,
      };
    }
    case 'NAVIGATE_HOME':
      return {
        ...state,
        currentView: 'welcome',
        viewHistory: ['welcome'],
        generationError: null,
      };
    case 'SET_LANGUAGE':
      localStorage.setItem('preferredLanguage', action.payload);
      return { ...state, currentLanguage: action.payload };
    case 'NAVIGATE_TO_QUIZ_INTRO':
        return {
            ...state,
            currentView: 'quizIntro',
            viewHistory: [...state.viewHistory, 'quizIntro'],
        };
    case 'START_QUIZ':
      return {
        ...state,
        currentView: 'quiz',
        viewHistory: [...state.viewHistory, 'quiz'],
        currentQuestionIndex: 0,
        userAnswers: [],
        userAnswersMap: {},
      };
    case 'SET_QUESTION_INDEX':
      return { ...state, currentQuestionIndex: action.payload };
    case 'SET_USER_ANSWERS':
      return {
          ...state,
          userAnswers: action.payload.answers,
          userAnswersMap: { ...state.userAnswersMap, ...action.payload.mapUpdate },
          userName: action.payload.name || state.userName,
          userAge: action.payload.age || state.userAge,
      };
    case 'LOGIN_SUCCESS':
      return {
        ...state,
        isAdminAuthenticated: true,
        loginError: null,
        currentView: 'savedResultsList',
        viewHistory: [...state.viewHistory, 'savedResultsList'],
      };
    case 'LOGIN_FAIL':
      return { ...state, loginError: action.payload };
    case 'LOGOUT':
      return {
        ...state,
        isAdminAuthenticated: false,
        loginError: null,
        currentView: 'welcome',
        viewHistory: ['welcome'],
      };
    case 'REPORTS_LOAD_START':
        return { ...state, savedResults: { isLoading: true, data: [], error: null } };
    case 'REPORTS_LOAD_SUCCESS':
        return { ...state, savedResults: { isLoading: false, data: action.payload, error: null } };
    case 'REPORTS_LOAD_FAILURE':
        return { ...state, savedResults: { isLoading: false, data: [], error: action.payload } };
    case 'SET_ACTIVE_REPORT':
        return {
            ...state,
            activeReport: action.payload.report,
            isNewReport: action.payload.isNew,
            currentView: 'results',
            viewHistory: [...state.viewHistory, 'results'],
            generationError: null,
        };
    case 'GENERATION_ERROR':
        return {
            ...state,
            currentView: 'generationError',
            generationError: action.payload,
            viewHistory: [...state.viewHistory, 'generationError'],
        };
    case 'SET_PROFESSIONS_STATE':
        return {
            ...state,
            professionsSearchTerm: action.payload.searchTerm,
            professionsCurrentPage: action.payload.page,
        };
    case 'PROFESSIONS_AI_SEARCH_START':
        return { ...state, professionsAIState: { isLoading: true, results: null, error: null } };
    case 'PROFESSIONS_AI_SEARCH_SUCCESS':
        return { ...state, professionsAIState: { isLoading: false, results: action.payload, error: null } };
    case 'PROFESSIONS_AI_SEARCH_ERROR':
        return { ...state, professionsAIState: { isLoading: false, results: null, error: action.payload } };
    case 'JOB_SEARCH_START':
      return { ...state, jobSearchState: { ...state.jobSearchState, isLoading: true, results: null, error: null, sources: [], isFallback: false } };
    case 'JOB_SEARCH_SUCCESS':
      return { 
          ...state, 
          jobSearchState: { 
              isLoading: false, 
              results: action.payload.results, 
              error: null, 
              sources: action.payload.sources,
              lastSearchTimestamp: Date.now(),
              isFallback: action.payload.isFallback || false
          } 
      };
    case 'JOB_SEARCH_ERROR':
      return { ...state, jobSearchState: { ...state.jobSearchState, isLoading: false, results: null, error: action.payload, sources: [] } };
    case 'PRAKTIKUM_COMPANY_SEARCH_START':
        return {
            ...state,
            praktikumSearchState: { 
                ...initialState.praktikumSearchState, 
                isLoadingCompany: true,
                field: action.payload.field,
                location: action.payload.location,
                internshipType: action.payload.internshipType,
            }
        };
    case 'PRAKTIKUM_COMPANY_SEARCH_SUCCESS':
        return {
            ...state,
            praktikumSearchState: { ...state.praktikumSearchState, isLoadingCompany: false, companyList: action.payload, error: null }
        };
    case 'PRAKTIKUM_COMPANY_SEARCH_ERROR':
        return {
            ...state,
            praktikumSearchState: { ...state.praktikumSearchState, isLoadingCompany: false, error: action.payload }
        };
    case 'PRAKTIKUM_SELECT_COMPANY':
        return {
            ...state,
            praktikumSearchState: { ...state.praktikumSearchState, selectedCompany: action.payload, generatedEmail: null }
        };
    case 'PRAKTIKUM_EMAIL_GEN_START':
        return {
            ...state,
            praktikumSearchState: { ...state.praktikumSearchState, isLoadingEmail: true, generatedEmail: null }
        };
    case 'PRAKTIKUM_EMAIL_GEN_SUCCESS':
        return {
            ...state,
            praktikumSearchState: { ...state.praktikumSearchState, isLoadingEmail: false, generatedEmail: action.payload }
        };
    case 'PRAKTIKUM_EMAIL_GEN_ERROR':
        return {
            ...state,
            praktikumSearchState: { ...state.praktikumSearchState, isLoadingEmail: false, error: action.payload }
        };
    case 'UPDATE_RESUME_FIELD':
        return {
            ...state,
            resumeState: { ...state.resumeState, [action.payload.field]: action.payload.value }
        };
    case 'UPDATE_RESUME_EXPERIENCE':
        const newExperience = state.resumeState.experience.map(item => 
            item.id === action.payload.id ? { ...item, [action.payload.field]: action.payload.value } : item
        );
        return { ...state, resumeState: { ...state.resumeState, experience: newExperience } };
    case 'ADD_RESUME_EXPERIENCE':
        return {
            ...state,
            resumeState: { 
                ...state.resumeState, 
                experience: [...state.resumeState.experience, { id: Date.now(), company: '', position: '', startDate: '', endDate: '', description: '' }] 
            }
        };
    case 'REMOVE_RESUME_EXPERIENCE':
        return {
            ...state,
            resumeState: { ...state.resumeState, experience: state.resumeState.experience.filter(i => i.id !== action.payload) }
        };
    case 'UPDATE_RESUME_EDUCATION':
        const newEducation = state.resumeState.education.map(item => 
            item.id === action.payload.id ? { ...item, [action.payload.field]: action.payload.value } : item
        );
        return { ...state, resumeState: { ...state.resumeState, education: newEducation } };
    case 'ADD_RESUME_EDUCATION':
        return {
            ...state,
            resumeState: { 
                ...state.resumeState, 
                education: [...state.resumeState.education, { id: Date.now(), school: '', degree: '', startDate: '', endDate: '' }] 
            }
        };
    case 'REMOVE_RESUME_EDUCATION':
        return {
            ...state,
            resumeState: { ...state.resumeState, education: state.resumeState.education.filter(i => i.id !== action.payload) }
        };
    case 'SET_RESUME_TEMPLATE':
        return { ...state, resumeState: { ...state.resumeState, selectedTemplate: action.payload } };
    case 'SET_VIEW_LOADING':
        return { ...state, currentView: 'loading', loadingMessage: null, viewHistory: [...state.viewHistory, 'loading'] };
    case 'UPDATE_LOADING_MSG':
        return { ...state, loadingMessage: action.payload };
    default:
      return state;
  }
};

// 3. Create a Simple Store
const createStore = (reducer, initialState) => {
  let state = initialState;
  const listeners = [];
  const getState = () => state;
  const dispatch = (action, options = { silent: false }) => {
    state = reducer(state, action);
    if (!options.silent) {
        listeners.forEach(listener => listener(state));
    }
  };
  const subscribe = (listener) => {
    listeners.push(listener);
    return () => { 
      const index = listeners.indexOf(listener);
      if (index > -1) listeners.splice(index, 1);
    };
  };
  return { getState, dispatch, subscribe };
};

const store = createStore(appReducer, initialState);

// Helper: Robust API Call with Exponential Backoff
const callGenAI = async (modelName, params, retries = 2, initialDelay = 1000) => {
    const ai = getAIClient();
    let currentDelay = initialDelay;

    for (let i = 0; i <= retries; i++) {
        try {
            const response = await ai.models.generateContent({
                model: modelName,
                ...params
            });
            return response;
        } catch (error) {
            const isQuotaError = error.message?.includes('429') || error.status === 429 || error.message?.includes('quota') || error.message?.includes('RESOURCE_EXHAUSTED');
            const isServerError = error.message?.includes('503') || error.status === 503 || error.message?.includes('Overloaded');
            
            if (isQuotaError) {
                console.warn("Quota exceeded. Stopping retries to save resources.");
                // Throw specific string for UI to handle
                throw new Error("QUOTA_EXCEEDED");
            }

            if (isServerError && i < retries) {
                await wait(currentDelay);
                currentDelay *= 2; 
                continue;
            }
            throw error;
        }
    }
};

const t = (key) => translations[store.getState().currentLanguage][key] || key;

// Render Helpers
const renderReadBtn = (text) => {
    const safeText = text.replace(/'/g, "&apos;").replace(/"/g, "&quot;");
    return `<button class="read-text-btn" data-text="${safeText}" aria-label="Read text aloud"><svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon><path d="M19.07 4.93a10 10 0 0 1 0 14.14M15.54 8.46a5 5 0 0 1 0 7.07"></path></svg></button>`;
};

const renderMicBtn = (targetInputId) => {
    return `<button class="mic-btn" data-target="${targetInputId}" aria-label="Speak answer" type="button"><svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z"></path><path d="M19 10v2a7 7 0 0 1-14 0v-2"></path><line x1="12" y1="19" x2="12" y2="23"></line><line x1="8" y1="23" x2="16" y2="23"></line></svg></button>`;
};

// Text-to-Speech
const stopSpeaking = () => { if ('speechSynthesis' in window) window.speechSynthesis.cancel(); };
const speakText = (text) => {
    stopSpeaking();
    if ('speechSynthesis' in window) {
        const msg = new SpeechSynthesisUtterance();
        msg.text = text;
        const currentLang = store.getState().currentLanguage;
        let langCode = 'de-DE';
        switch(currentLang) {
            case 'ar': langCode = 'ar-SA'; break;
            case 'en': langCode = 'en-US'; break;
            case 'tr': langCode = 'tr-TR'; break;
            case 'uk': langCode = 'uk-UA'; break;
            case 'de': langCode = 'de-DE'; break;
        }
        msg.lang = langCode;
        window.speechSynthesis.speak(msg);
    }
};

const startDictation = (inputId) => {
    // @ts-ignore
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) { alert("Sorry, your browser doesn't support speech recognition."); return; }
    const recognition = new SpeechRecognition();
    const currentLang = store.getState().currentLanguage;
    let langCode = 'de-DE';
     switch(currentLang) { 
         case 'ar': langCode = 'ar-SA'; break; 
         case 'en': langCode = 'en-US'; break; 
         case 'tr': langCode = 'tr-TR'; break; 
         case 'uk': langCode = 'uk-UA'; break; 
         case 'de': langCode = 'de-DE'; break;
     }
    recognition.lang = langCode;
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;
    const micBtn = document.querySelector(`.mic-btn[data-target="${inputId}"]`);
    micBtn?.classList.add('listening');
    recognition.start();
    recognition.onresult = (event) => {
        const speechResult = event.results[0][0].transcript;
        const input = document.getElementById(inputId) as HTMLInputElement;
        if (input) { input.value = speechResult; input.dispatchEvent(new Event('input')); }
        micBtn?.classList.remove('listening');
    };
    recognition.onspeechend = () => { recognition.stop(); micBtn?.classList.remove('listening'); };
    recognition.onerror = (event) => { console.error('Speech error', event.error); micBtn?.classList.remove('listening'); };
    // @ts-ignore
    window.currentRecognition = recognition;
};

// Gears Loader HTML
const getLoaderHtml = () => {
  const renderTeeth = (count) => {
      let html = '';
      for(let i=0; i<count; i++) {
          const deg = (360/count) * i;
          html += `<div class="tooth" style="transform: rotate(${deg}deg)"></div>`;
      }
      return html;
  };

  return `
  <div class="gears-container" role="status" aria-label="Loading">
      <div class="gear-wrapper big">
          <div class="gear">
              ${renderTeeth(8)}
              <div class="center">
                <div class="axle"></div>
              </div>
          </div>
      </div>
      <div class="gear-wrapper small">
          <div class="gear">
              ${renderTeeth(6)}
              <div class="center">
                <div class="axle"></div>
              </div>
          </div>
      </div>
  </div>`;
};

// View Renderers
const renderLanguageSwitcher = (state) => {
    const currentLangName = translations[state.currentLanguage].langName;
    const otherLangs = Object.keys(translations).filter(lang => lang !== state.currentLanguage);
    const chevronIcon = `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="chevron-icon"><path d="m6 9 6 6 6-6"/></svg>`;
    langSwitcherContainer.innerHTML = `<div class="lang-switcher-dropdown"><button class="lang-btn-current">${currentLangName}${chevronIcon}</button><div class="lang-dropdown-content"><ul>${otherLangs.map(lang => `<li><button class="lang-option-btn" data-lang="${lang}">${translations[lang].langName}</button></li>`).join('')}</ul></div></div>`;
};

const renderHeaderActions = (state) => {
    if (state.isAdminAuthenticated) {
        headerActionsContainer.innerHTML = `<button id="view-reports-btn" class="btn secondary">${t('viewReports')}</button><button id="logout-btn" class="btn">${t('logout')}</button>`;
    } else {
        headerActionsContainer.innerHTML = `<button id="admin-login-btn" class="btn">${t('adminLogin')}</button>`;
    }
};

const renderTopNav = (state) => {
    const isRTL = translations[state.currentLanguage].dir === 'rtl';
    const backButton = `<button id="top-back-btn" class="btn secondary small-btn">${t('back')}</button>`;
    const homeButton = `<button id="top-home-btn" class="btn secondary small-btn">${t('home')}</button>`;
    return `<div class="top-nav-container">${isRTL ? homeButton : backButton}${isRTL ? backButton : homeButton}</div>`;
};

const renderWelcome = (state) => {
  const titleText = t('welcomeTitle');
  const descText = t('welcomeDesc');
  
  const mainContentHTML = `<h1>${titleText} ${renderReadBtn(titleText)}</h1><p>${descText} ${renderReadBtn(descText)}</p><div class="welcome-actions"><div id="start-quiz-card" class="action-card primary"><h3>${t('startQuiz')}</h3><p>${t('startQuizDesc')}</p></div><div id="create-cv-card" class="action-card"><h3>${t('createResume')}</h3><p>${t('createResumeDesc')}</p></div><div id="browse-professions-card" class="action-card"><h3>${t('browseProfessions')}</h3><p>${t('browseProfessionsDesc')}</p></div><div id="job-search-card" class="action-card"><h3>${t('searchAvailableJobs')}</h3><p>${t('searchAvailableJobsDesc')}</p></div><div id="praktikum-search-card" class="action-card"><h3>${t('searchForPraktikum')}</h3><p>${t('searchForPraktikumDesc')}</p></div></div>`;
  const adminExtraContent = state.isAdminAuthenticated ? `<div class="admin-extra-section"><div class="admin-extra-content"><h3>${t('futureProjectTitle')}</h3><p>${t('futureProjectDesc')}</p></div><div class="admin-extra-content"><h3>${t('futureProjectTitle')}</h3><p>${t('futureProjectDesc')}</p></div></div>` : '';
  root.innerHTML = `<div class="page-container"><div class="container welcome-container">${mainContentHTML}${adminExtraContent}</div></div>`;
};

const renderQuizIntro = (state) => {
    const introTitle = t('quizIntroTitle');
    const introDesc = t('quizIntroDesc');
    root.innerHTML = `<div class="page-container"><div class="container quiz-intro-container">${renderTopNav(state)}<h1>${introTitle} ${renderReadBtn(introTitle)}</h1><p>${introDesc} ${renderReadBtn(introDesc)}</p><button id="start-quiz-now-btn" class="btn">${t('quizIntroStartBtn')}</button></div></div>`;
};

const checkCondition = (question, userAnswersMap) => {
    if (!question.trigger) return true;
    const { questionId, values } = question.trigger;
    const previousAnswer = userAnswersMap[questionId];
    if (!previousAnswer) return false;
    return values.includes(previousAnswer);
};

const getNextValidIndex = (currentIndex, questions, userAnswersMap) => {
    let nextIndex = currentIndex + 1;
    while (nextIndex < questions.length) {
        if (checkCondition(questions[nextIndex], userAnswersMap)) return nextIndex;
        nextIndex++;
    }
    return -1;
};

const getPrevValidIndex = (currentIndex, questions, userAnswersMap) => {
    let prevIndex = currentIndex - 1;
    while (prevIndex >= 0) {
        if (checkCondition(questions[prevIndex], userAnswersMap)) return prevIndex;
        prevIndex--;
    }
    return -1;
};

const renderQuiz = (state) => {
  const questions = quizQuestions[state.currentLanguage];
  if (!questions || questions.length === 0) { 
    root.innerHTML = `<div class="page-container"><div class="container"><p>${t('loading')}</p></div></div>`;
    return;
  }
  const question = questions[state.currentQuestionIndex];
  if (!question) {
     root.innerHTML = `<div class="page-container"><div class="container"><p>${t('errorText')}</p></div></div>`;
     return;
  }
  const progress = ((state.currentQuestionIndex) / questions.length) * 100;
  const nextIndex = getNextValidIndex(state.currentQuestionIndex, questions, state.userAnswersMap);
  const isLastQuestion = nextIndex === -1;
  let questionContent;
  const value = state.userAnswersMap[question.id] || '';

  if (question.type === 'text') {
      questionContent = `<div class="quiz-input-group"><label>${question.question}</label><div class="input-wrapper">${question.id === 'name' ? `<input type="text" id="quiz-input" value="${value}" placeholder="${t('answerHere')}">` : `<textarea id="quiz-input" rows="5" placeholder="${t('answerHere')}">${value}</textarea>`}${renderMicBtn('quiz-input')}</div></div>`;
  } else if (question.type === 'number') {
    questionContent = `<div class="quiz-input-group"><label>${question.question}</label><div class="input-wrapper"><input type="number" id="quiz-input" value="${value}" placeholder="${t('answerHere')}">${renderMicBtn('quiz-input')}</div></div>`;
  } else {
     questionContent = `<div class="options-list">${question.options.map((option) => `<button type="button" class="option-text-row ${value === option ? 'selected' : ''}" data-option="${option}"><span class="radio-circle"></span><span class="option-text">${option}</span></button>`).join('')}</div>`;
  }

  root.innerHTML = `<div class="page-container"><div class="container quiz-container">${renderTopNav(state)}<div class="progress-bar"><div class="progress-bar-inner" style="width: ${progress}%"></div></div><p class="question-text">${question.question} ${renderReadBtn(question.question)}</p>${questionContent}<div class="quiz-nav"><button type="button" id="back-btn" class="btn secondary" ${state.currentQuestionIndex === 0 ? 'disabled' : ''}>${t('back')}</button>${isLastQuestion ? `<button type="button" id="finish-btn" class="btn">${t('getResults')}</button>` : `<button type="button" id="next-btn" class="btn">${t('next')}</button>`}</div></div></div>`;
};

const renderLoading = (title, desc) => {
  root.innerHTML = `
    <div class="page-container">
        <div class="container loader-container">
            ${getLoaderHtml()}
            <h2 class="loading-title">${title}</h2>
            <p class="loading-desc">${desc}</p>
        </div>
    </div>`;
};

const renderGenerationError = (state) => {
    const errorRaw = state.generationError || '';
    const displayError = errorRaw === 'QUOTA_EXCEEDED' ? t('quotaExceededError') : errorRaw;
    
    root.innerHTML = `
        <div class="page-container">
            <div class="container" style="text-align: center;">
                ${renderTopNav(state)}
                <div style="background-color: #fdedec; border: 2px solid #e74c3c; border-radius: 8px; padding: 2rem; margin-top: 1rem;">
                    <h2 style="color: #c0392b; margin-top: 0;">${t('errorText')}</h2>
                    <p style="color: #2c3e50;">${displayError}</p>
                    <button id="finish-btn" class="btn" style="margin-top: 2rem;">${t('restart')} / Retry</button>
                </div>
            </div>
        </div>
    `;
};

const renderResults = async (state) => {
  const { activeReport: results, isNewReport: isNew } = state;
  if (!results) { store.dispatch({ type: 'NAVIGATE_HOME' }); return; }
  
  const personalitySummaryHtml = await marked.parse(results.personalitySummary);
  const careerAdviceHtml = await marked.parse(results.careerAdvice);

  const cleanPersonality = results.personalitySummary.replace(/[*#]/g, '');
  const cleanAdvice = results.careerAdvice.replace(/[*#]/g, '');

  root.innerHTML = `<div class="page-container"><div class="container results-container">${renderTopNav(state)}<div class="results-header-section"><h1>${t('resultsTitleFor').replace('{name}', results.userName || t('you'))}</h1><p class="results-subtitle">${t('quizIntroDesc')}</p></div><div class="creative-card animate-delay-1"><h2><svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg> ${t('personalitySummary')} ${renderReadBtn(cleanPersonality)}</h2><div class="creative-card-content">${personalitySummaryHtml}</div></div><section class="creative-jobs-section animate-delay-2"><h2>${t('recommendedPaths')}</h2><div class="creative-jobs-grid">${results.jobSuggestions.map(job => `<div class="creative-job-card"><div class="job-card-header"><h3>${job.title} ${renderReadBtn(`${job.title}. ${job.description}`)}</h3></div><div class="job-card-body"><p><strong>${t('schemaDescription') || 'Description'}:</strong> ${job.description}</p><div style="margin-top:10px; padding:10px; background:#f0f8ff; border-radius:5px;"><strong>💡 ${t('schemaWhyFit')}:</strong> ${job.whyThisFits || ''}</div><div style="margin-top:10px; padding:10px; background:#fff3e0; border-radius:5px;"><strong>🚀 ${t('schemaNextSteps')}:</strong> ${job.nextSteps || ''}</div></div><div class="job-card-footer"><svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg><span>${job.details.length > 60 ? job.details.substring(0, 60) + '...' : job.details}</span></div></div>`).join('')}</div></section><div class="creative-card creative-advice-card animate-delay-3" style="margin-top: 3rem;"><h2><svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg> ${t('careerAdvice')} ${renderReadBtn(cleanAdvice)}</h2><div class="card-content">${careerAdviceHtml}</div></div><div class="results-actions-bar"><button id="print-btn" class="btn secondary">${t('printReport')}</button><button id="save-btn" class="btn" >${t('saveReport')}</button></div></div></div>`;
};

const renderJobSearch = (state) => {
    const { isLoading, results, error, sources } = state.jobSearchState;
    let resultsHtml = '';
    
    if (isLoading) {
        resultsHtml = `<div class="job-search-container" style="text-align:center;">${getLoaderHtml()}<p>${t('jobSearchLoading')}</p></div>`;
    } else if (error) {
        const displayError = error === 'QUOTA_EXCEEDED' ? t('quotaExceededError') : error;
        resultsHtml = `<p class="error-message">${displayError}</p>`;
    } else if (results && results.opportunities && results.opportunities.length > 0) {
        const opportunities = results.opportunities;
        
        resultsHtml = `
        <div class="creative-jobs-grid" style="margin-top: 2rem;">
            ${opportunities.map(opp => {
                const isDirect = opp.type && (opp.type.toLowerCase().includes('direct') || opp.type.toLowerCase().includes('employer') || opp.type.toLowerCase().includes('company'));
                const badgeClass = isDirect ? 'badge-direct' : 'badge-portal';
                // Helper to ensure URL works
                let safeUrl = opp.url;
                if (!safeUrl.startsWith('http')) safeUrl = 'https://' + safeUrl;
                
                // Fallback search URL (Fixed: Add Google fallback)
                const googleSearchUrl = `https://www.google.com/search?q=${encodeURIComponent(opp.organization + ' ' + opp.title + ' jobs ' + (opp.location || ''))}`;

                return `
                <div class="creative-job-card opportunity-card">
                    <div class="job-card-header" style="background: ${isDirect ? 'var(--primary-gradient)' : 'linear-gradient(135deg, #34495e 0%, #2c3e50 100%)'}">
                        <h3>${opp.title}</h3>
                        <span class="opp-badge ${badgeClass}">${opp.type || 'Job'}</span>
                    </div>
                    <div class="job-card-body">
                        <h4 style="margin: 0 0 0.5rem 0; color: var(--text-color);">${opp.organization}</h4>
                        <p style="margin-bottom: 0.5rem; font-size: 0.9rem; color: #666;">📍 ${opp.location || 'Deutschland'}</p>
                        ${opp.snippet ? `<p style="font-size: 0.85rem; font-style: italic; color: #777; margin-bottom: 1rem;">"${opp.snippet}"</p>` : ''}
                        
                        <div style="margin-top: auto; display: flex; gap: 0.5rem;">
                            <a href="${safeUrl}" target="_blank" rel="noopener noreferrer" class="btn small-btn" style="flex: 1; justify-content: center;">
                                ${t('visitSite')} &rarr;
                            </a>
                            <a href="${googleSearchUrl}" target="_blank" rel="noopener noreferrer" class="btn secondary small-btn" style="padding: 0.5rem 0.8rem;" aria-label="Google Search" title="Search on Google">
                                <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>
                            </a>
                        </div>
                    </div>
                </div>
            `}).join('')}
        </div>`;
    } else if (results) {
         resultsHtml = `<p style="margin-top: 2rem;">${t('noJobsFound')}</p>`;
    }

    root.innerHTML = `
        <div class="page-container">
            <div class="container job-search-container">
                ${renderTopNav(state)}
                <h1>${t('searchAvailableJobs')}</h1>
                <p>${t('jobSearchDesc')}</p>
                <div class="job-search-form" style="display:flex; flex-direction:column; gap:1rem; margin-bottom:2rem;">
                    <input type="text" id="job-title-input" placeholder="${t('jobTitlePlaceholder')}">
                    <input type="text" id="job-location-input" placeholder="${t('locationPlaceholder')}">
                    
                    <div class="radius-control">
                        <label for="radius-slider">${t('radiusLabel')} <span id="radius-value">20</span> km</label>
                        <input type="range" id="radius-slider" min="5" max="100" step="5" value="20">
                    </div>

                    <button id="perform-job-search-btn" class="btn">${t('search')}</button>
                </div>
                <div id="job-search-results-container">${resultsHtml}</div>
            </div>
        </div>
    `;
};

const renderResumeCreator = (state) => {
    const { resumeState } = state;
    root.innerHTML = `
        <div class="page-container">
            <div class="container resume-builder-container">
                ${renderTopNav(state)}
                <h1>${t('resumeTitle')}</h1>
                <p>${t('resumeDesc')}</p>
                
                <div class="resume-section">
                    <h3>${t('resumeSelectTemplate')}</h3>
                    <div class="template-selector">
                        ${['modern', 'classic', 'creative'].map(tpl => `
                            <button class="template-option ${resumeState.selectedTemplate === tpl ? 'selected' : ''}" data-template="${tpl}">
                                <div class="template-preview ${tpl}"></div>
                                <span>${t('template' + tpl.charAt(0).toUpperCase() + tpl.slice(1))}</span>
                            </button>
                        `).join('')}
                    </div>
                </div>

                <div class="resume-section">
                    <h3>${t('resumePersonalInfo')}</h3>
                    <div class="form-row">
                        <div class="input-group">
                            <label>${t('resumeFullName')}</label>
                            <input type="text" class="resume-input" data-field="fullName" placeholder="${t('resumeFullName')}" value="${resumeState.fullName}">
                        </div>
                        <div class="input-group">
                            <label>${t('resumeJobTitle')}</label>
                            <input type="text" class="resume-input" data-field="jobTitle" placeholder="${t('resumeJobTitle')}" value="${resumeState.jobTitle}">
                        </div>
                    </div>
                    <div class="form-row">
                        <div class="input-group">
                            <label>${t('resumeEmail')}</label>
                            <input type="text" class="resume-input" data-field="email" placeholder="${t('resumeEmail')}" value="${resumeState.email}">
                        </div>
                        <div class="input-group">
                            <label>${t('resumePhone')}</label>
                            <input type="text" class="resume-input" data-field="phone" placeholder="${t('resumePhone')}" value="${resumeState.phone}">
                        </div>
                    </div>
                    <div class="input-group">
                        <label>${t('resumeAddress')}</label>
                        <input type="text" class="resume-input" data-field="address" placeholder="${t('resumeAddress')}" value="${resumeState.address}">
                    </div>
                    <div class="input-group" style="margin-top: 1rem;">
                        <label>${t('resumeSummary')}</label>
                        <textarea class="resume-input" data-field="summary" placeholder="${t('resumeSummary')}" rows="4">${resumeState.summary}</textarea>
                    </div>
                </div>

                <div class="resume-section">
                    <h3>${t('resumeExperience')}</h3>
                    <div id="experience-list">
                        ${resumeState.experience.map((exp) => `
                            <div class="experience-item card-like">
                                <div class="form-row">
                                    <div class="input-group">
                                        <label>${t('resumeCompany')}</label>
                                        <input type="text" placeholder="${t('resumeCompany')}" value="${exp.company}" class="resume-exp-input" data-id="${exp.id}" data-field="company">
                                    </div>
                                    <div class="input-group">
                                        <label>${t('resumePosition')}</label>
                                        <input type="text" placeholder="${t('resumePosition')}" value="${exp.position}" class="resume-exp-input" data-id="${exp.id}" data-field="position">
                                    </div>
                                </div>
                                <div class="form-row">
                                    <div class="input-group">
                                        <label>${t('resumeDateStart')}</label>
                                        <input type="text" placeholder="${t('resumeDateStart')}" value="${exp.startDate}" class="resume-exp-input" data-id="${exp.id}" data-field="startDate">
                                    </div>
                                    <div class="input-group">
                                        <label>${t('resumeDateEnd')}</label>
                                        <input type="text" placeholder="${t('resumeDateEnd')}" value="${exp.endDate}" class="resume-exp-input" data-id="${exp.id}" data-field="endDate">
                                    </div>
                                </div>
                                <div class="input-group">
                                    <label>${t('resumeDescription')}</label>
                                    <textarea placeholder="${t('resumeDescription')}" class="resume-exp-input" data-id="${exp.id}" data-field="description" rows="3">${exp.description}</textarea>
                                </div>
                                <button class="btn secondary remove-exp-btn" data-id="${exp.id}">${t('remove')}</button>
                            </div>
                        `).join('')}
                    </div>
                    <button id="add-exp-btn" class="btn secondary small-btn">${t('resumeAddExperience')}</button>
                </div>

                <div class="resume-section">
                    <h3>${t('resumeEducation')}</h3>
                    <div id="education-list">
                        ${resumeState.education.map((edu) => `
                            <div class="education-item card-like">
                                <div class="form-row">
                                    <div class="input-group">
                                        <label>${t('resumeSchool')}</label>
                                        <input type="text" placeholder="${t('resumeSchool')}" value="${edu.school}" class="resume-edu-input" data-id="${edu.id}" data-field="school">
                                    </div>
                                    <div class="input-group">
                                        <label>${t('resumeDegree')}</label>
                                        <input type="text" placeholder="${t('resumeDegree')}" value="${edu.degree}" class="resume-edu-input" data-id="${edu.id}" data-field="degree">
                                    </div>
                                </div>
                                <div class="form-row">
                                    <div class="input-group">
                                        <label>${t('resumeDateStart')}</label>
                                        <input type="text" placeholder="${t('resumeDateStart')}" value="${edu.startDate}" class="resume-edu-input" data-id="${edu.id}" data-field="startDate">
                                    </div>
                                    <div class="input-group">
                                        <label>${t('resumeDateEnd')}</label>
                                        <input type="text" placeholder="${t('resumeDateEnd')}" value="${edu.endDate}" class="resume-edu-input" data-id="${edu.id}" data-field="endDate">
                                    </div>
                                </div>
                                <button class="btn secondary remove-edu-btn" data-id="${edu.id}">${t('remove')}</button>
                            </div>
                        `).join('')}
                    </div>
                    <button id="add-edu-btn" class="btn secondary small-btn">${t('resumeAddEducation')}</button>
                </div>

                <div class="resume-section">
                    <h3>${t('resumeSkills')}</h3>
                    <div class="input-group">
                        <label>${t('resumeSkills')}</label>
                        <textarea class="resume-input" data-field="skills" placeholder="${t('resumeSkillsPlaceholder')}" rows="4">${resumeState.skills}</textarea>
                    </div>
                </div>

                <button id="generate-resume-btn" class="btn">${t('resumeGenerateBtn')}</button>
            </div>
        </div>
    `;
};

const renderResumePreview = (state) => {
    const { resumeState } = state;
    
    // Generate HTML based on template
    const expHtml = resumeState.experience.map(e => `
        <div class="resume-item">
            <h4>${e.position} <span class="at-company">@ ${e.company}</span></h4>
            <div class="resume-meta">${e.startDate} - ${e.endDate}</div>
            <p>${e.description}</p>
        </div>
    `).join('');
    
    const eduHtml = resumeState.education.map(e => `
        <div class="resume-item">
            <h4>${e.degree}</h4>
            <div class="resume-meta">${e.school}, ${e.startDate} - ${e.endDate}</div>
        </div>
    `).join('');

    const templateClass = `template-${resumeState.selectedTemplate}`;

    const resumeHtml = `
        <div class="resume-paper ${templateClass}">
            <div class="resume-sidebar">
                <div class="resume-avatar">
                    <img src="${resumeState.photo || 'https://via.placeholder.com/150'}" alt="Profile">
                </div>
                <div class="resume-contact">
                    <h3>${t('resumePersonalInfo')}</h3>
                    <p>📧 ${resumeState.email}</p>
                    <p>📱 ${resumeState.phone}</p>
                    <p>📍 ${resumeState.address}</p>
                </div>
                <div class="resume-skills-section">
                    <h3>${t('resumeSkills')}</h3>
                    <p>${resumeState.skills}</p>
                </div>
            </div>
            <div class="resume-main">
                <div class="resume-header">
                    <h1>${resumeState.fullName}</h1>
                    <h2>${resumeState.jobTitle}</h2>
                    <p class="resume-summary">${resumeState.summary}</p>
                </div>
                <div class="resume-body-section">
                    <h3>${t('resumeExperience')}</h3>
                    ${expHtml}
                </div>
                <div class="resume-body-section">
                    <h3>${t('resumeEducation')}</h3>
                    ${eduHtml}
                </div>
            </div>
        </div>
    `;

    root.innerHTML = `
        <div class="page-container">
            <div class="container resume-preview-wrapper">
                ${renderTopNav(state)}
                <div class="preview-toolbar" style="margin-bottom: 1rem; display: flex; gap: 1rem;">
                    <button id="download-pdf-btn" class="btn">${t('resumeDownloadPDF')}</button>
                    <button id="edit-resume-btn" class="btn secondary">${t('resumeEdit')}</button>
                </div>
                ${resumeHtml}
            </div>
        </div>
    `;
};

const renderProfessionsList = (state) => {
    const { isLoading, results, error } = state.professionsAIState;
    let html = `<div class="page-container"><div class="container professions-container">${renderTopNav(state)}<h1>${t('browseProfessions')}</h1>
    <div class="professions-controls" style="display:flex; gap:0.5rem; margin-bottom:2rem;">
        <input type="search" id="search-professions" placeholder="${t('searchPlaceholder')}" value="${state.professionsSearchTerm}">
        <button id="ai-search-btn" class="btn" style="white-space:nowrap;">${t('searchOnline')}</button>
    </div>
    <div id="professions-grid" class="creative-jobs-grid">`;
    
    if (isLoading) {
        html += `<div style="grid-column: 1/-1; text-align: center;">${getLoaderHtml()}<p>${t('loadingAIResults')}</p></div>`;
    } else if (error) {
        const displayError = error === 'QUOTA_EXCEEDED' ? t('quotaExceededError') : t('aiSearchError');
        html += `<div style="grid-column: 1/-1;"><p class="error-message">${displayError}</p></div>`;
    } else if (results && results.length > 0) {
        html += results.map(p => `
            <div class="creative-job-card">
                <div class="job-card-header"><h3>${p.title}</h3></div>
                <div class="job-card-body">
                    <p>${p.description}</p><br>
                    <strong>${t('type') || 'Type'}:</strong> ${p.type}
                </div>
                 <div class="job-card-footer">
                     <a href="${p.url}" target="_blank" class="btn small-btn" style="width:100%; justify-content:center;">${t('viewOnBerufenet')} &rarr;</a>
                 </div>
            </div>
        `).join('');
    } else {
        html += `<p style="grid-column: 1/-1; text-align: center;">${t('noAIResults')}</p>`;
    }
    html += `</div></div></div>`;
    root.innerHTML = html;
};

const renderPraktikumIntro = (state) => {
    root.innerHTML = `
        <div class="page-container">
            <div class="container praktikum-intro-container">
                ${renderTopNav(state)}
                <h1>${t('praktikumIntroTitle')}</h1>
                <p>${t('praktikumIntroDesc1')}</p>
                <p>${t('praktikumIntroDesc2')}</p>
                <div style="background:rgba(255,255,0,0.1); padding:1rem; border-radius:8px; margin:1rem 0;">${t('praktikumIntroDisclaimer')}</div>
                <button id="start-praktikum-search-btn" class="btn">${t('praktikumIntroStartBtn')}</button>
            </div>
        </div>
    `;
};

const renderPraktikumSearch = (state) => {
    const { isLoadingCompany, companyList, selectedCompany, generatedEmail, isLoadingEmail, error } = state.praktikumSearchState;
    
    let content = `
        <div class="form-group" style="margin-bottom:1rem;">
            <label>${t('fieldPlaceholder')}</label>
            <input type="text" id="praktikum-field" value="${state.praktikumSearchState.field}" placeholder="IT, Marketing...">
        </div>
        <div class="form-group" style="margin-bottom:1rem;">
            <label>${t('location')}</label>
            <input type="text" id="praktikum-location" value="${state.praktikumSearchState.location}" placeholder="Berlin...">
        </div>
        <div class="form-group" style="margin-bottom:1rem;">
            <label>${t('internshipTypeLabel')}</label>
            <select id="praktikum-type">
                <option value="Schülerpraktikum">${t('internshipTypeSchool')}</option>
                <option value="Ausbildung">${t('internshipTypeAusbildung')}</option>
                <option value="Berufsorientierung">${t('internshipTypeOrientation')}</option>
            </select>
        </div>
        <button id="find-companies-btn" class="btn">${t('praktikumSearchBtn')}</button>
    `;

    if (isLoadingCompany) {
        content += `<div class="praktikum-search-container" style="margin-top:2rem;">${getLoaderHtml()}</div><p>${state.loadingMessage || t('praktikumCompanyLoading')}</p>`;
    } else if (error) {
        const displayError = error === 'QUOTA_EXCEEDED' ? t('quotaExceededError') : error;
        content += `<div class="error-container" style="margin-top: 2rem; background: #fff0f0; border-left: 5px solid #e74c3c; padding: 1rem; border-radius: 4px;"><p class="error-message" style="margin: 0; color: #c0392b; font-weight: bold;">${displayError}</p></div>`;
    } else if (companyList.length > 0) {
        content += `<div class="company-list" style="margin-top:2rem;"><h3>${t('praktikumCompanyResult')}</h3>`;
        content += companyList.map((c, idx) => `
            <div class="action-card" style="margin-bottom:1rem; text-align:left; border:1px solid #ddd;">
                <h4>${c.name}</h4>
                <p>${c.address}</p>
                <a href="${c.website}" target="_blank" style="color:var(--primary-color); display:block; margin-bottom:0.5rem;">${t('companyWebsite')}</a>
                <button class="btn small-btn select-company-btn" data-index="${idx}">${t('select')}</button>
            </div>
        `).join('');
        content += `</div>`;
    }

    if (selectedCompany) {
        content = `
            <h3>${t('selected')}: ${selectedCompany.name}</h3>
            <div class="email-gen-section">
                <p>${t('praktikumGenerateEmailTitle')}</p>
                <input type="text" id="user-fullname" placeholder="${t('yourNamePlaceholder')}" value="${state.userName}" style="margin-bottom:1rem;">
                <button id="generate-email-btn" class="btn">${t('praktikumGenerateEmailBtn')}</button>
            </div>
        `;
        if (isLoadingEmail) {
            content += `<div class="loader-container">${getLoaderHtml()}</div><p>${state.loadingMessage || t('praktikumEmailLoading')}</p>`;
        } else if (generatedEmail) {
            content += `
                <div class="email-result" style="background:#f9f9f9; padding:1rem; border-radius:8px; margin-top:1rem; white-space:pre-wrap;">${generatedEmail}</div>
                <button id="copy-email-btn" class="btn secondary" style="margin-top:1rem;">${t('copyEmail')}</button>
                <button id="reset-praktikum-btn" class="btn secondary" style="margin-top:1rem;">${t('back')}</button>
            `;
        }
    }

    root.innerHTML = `<div class="page-container"><div class="container">${renderTopNav(state)}<h1>${t('searchForPraktikum')}</h1>${content}</div></div>`;
};

const renderSavedResultsList = (state) => {
    const {isLoading, data, error} = state.savedResults;
    let content = '';

    if(isLoading) {
        content = `${getLoaderHtml()}<p>${t('loading')}</p>`;
    } else if (error) {
        content = `<p class="error-message">${error}</p>`;
    } else if (data.length > 0) {
        content = `<ul>${data.map((result) => `<li class="report-item"><div class="report-item-info"><span class="name">${result.userName || t('anonymousReport')}</span><span class="date">${new Date(result.savedDate).toLocaleDateString(state.currentLanguage)}</span></div><div class="report-item-actions"><button class="btn view-details-btn" data-id="${result.id}">${t('viewDetails')}</button><button class="btn delete delete-btn" data-id="${result.id}">${t('delete')}</button></div></li>`).join('')}</ul>`;
    } else {
        content = `<p>${t('noSavedReports')}</p>`;
    }
    
    root.innerHTML = `<div class="page-container"><div class="container saved-reports-container">${renderTopNav(state)}<h1>${t('savedReportsTitle')}</h1><button id="create-cv-btn" class="btn small-btn" style="margin-bottom: 1.5rem; width: 100%; justify-content: center;">${t('createResume')}</button>${content}</div></div>`;
};

const renderAdminLogin = (state) => {
    root.innerHTML = `<div class="page-container login-page-wrapper"><div class="container admin-login-container">${renderTopNav(state)}<h1>${t('login')}</h1><form id="login-form" class="login-form"><div class="input-group-glass"><input type="text" id="username" required autocomplete="off"><label for="username">${t('username')}</label></div><div class="input-group-glass"><input type="password" id="password" required><label for="password">${t('password')}</label></div><button type="submit" class="btn login-btn">${t('login')}</button></form>${state.loginError ? `<p class="error-message glass-error">${state.loginError}</p>` : ''}</div></div>`;
};

// API Logic - Job Search with Prompt Engineering Fix
const getLiveJobs = async (jobTitle, location, radius) => {
    // 1. Check Cache First
    const CACHE_KEY = `job_search_v6_${jobTitle.trim().toLowerCase()}_${location.trim().toLowerCase()}_${radius}`;
    
    const cachedResult = getCachedData(CACHE_KEY);
    if (cachedResult) {
        console.log("Serving Jobs from Cache");
        store.dispatch({ type: 'JOB_SEARCH_SUCCESS', payload: cachedResult });
        return;
    }

    store.dispatch({ type: 'JOB_SEARCH_START' });
    
    try {
        const prompt = `
        You are a job search assistant. Find active job listings or relevant career pages for '${jobTitle}' in '${location}' (within ${radius}km).
        Use Google Search to find real URLs. 
        
        CRITICAL RULE: For direct employers (type: 'Direct Employer'), ALWAYS prefer the main 'Career' (Karriere) or 'Jobs' overview page URL of the company (e.g. company.com/karriere). DO NOT return links to specific job advertisements (e.g. PDFs or specific job IDs) as they expire quickly and lead to 404 errors.
        For 'Job Portal', return the search result page.

        Return a single list containing both direct employer pages and relevant job board search results. 
        Mark 'type' clearly as 'Direct Employer' if it is a specific company career page, or 'Job Portal' if it is an aggregator.
        `;

        const schema = {
            type: Type.OBJECT,
            properties: {
                opportunities: {
                    type: Type.ARRAY,
                    items: {
                        type: Type.OBJECT,
                        properties: {
                            title: { type: Type.STRING },
                            organization: { type: Type.STRING },
                            location: { type: Type.STRING },
                            url: { type: Type.STRING },
                            type: { type: Type.STRING },
                            snippet: { type: Type.STRING }
                        },
                        required: ["title", "organization", "url", "type"]
                    }
                }
            }
        };

        const response = await callGenAI('gemini-3-flash-preview', { 
            contents: prompt,
            config: { 
                responseMimeType: "application/json",
                responseSchema: schema,
                tools: [{googleSearch: {}}],
            } 
        });
        
        const cleanJson = response.text ? response.text.replace(/```json/g, '').replace(/```/g, '').trim() : "{}";
        const results = JSON.parse(cleanJson);
        const payload = { results, sources: [] }; 

        // 2. Save to Cache on Success
        setCachedData(CACHE_KEY, payload);

        store.dispatch({ type: 'JOB_SEARCH_SUCCESS', payload });
    } catch (error) {
        store.dispatch({ type: 'JOB_SEARCH_ERROR', payload: error.message });
    }
};

const performBerufenetSearch = async (term) => {
    // 1. Check Cache
    const CACHE_KEY = `berufenet_v2_${term.trim().toLowerCase()}`;
    const cachedResult = getCachedData(CACHE_KEY);
    if (cachedResult) {
        store.dispatch({ type: 'PROFESSIONS_AI_SEARCH_SUCCESS', payload: cachedResult });
        return;
    }

    store.dispatch({ type: 'PROFESSIONS_AI_SEARCH_START' });
    try {
        const prompt = `Search for the profession '${term}' on https://web.arbeitsagentur.de/berufenet/. Return JSON with 'professions' array: title, description, url, type.`;
        const schema = {
            type: Type.OBJECT,
            properties: {
                professions: {
                    type: Type.ARRAY,
                    items: {
                        type: Type.OBJECT,
                        properties: {
                            title: { type: Type.STRING },
                            description: { type: Type.STRING },
                            url: { type: Type.STRING },
                            type: { type: Type.STRING }
                        },
                        required: ["title", "description", "url", "type"]
                    }
                }
            }
        };

        const response = await callGenAI('gemini-3-flash-preview', {
            contents: prompt,
            config: {
                responseMimeType: "application/json",
                responseSchema: schema,
                tools: [{ googleSearch: {} }]
            }
        });
        const data = JSON.parse(response.text.replace(/```json/g, '').replace(/```/g, '').trim());
        const resultPayload = data.professions || [];
        
        // 2. Save to Cache
        setCachedData(CACHE_KEY, resultPayload);

        store.dispatch({ type: 'PROFESSIONS_AI_SEARCH_SUCCESS', payload: resultPayload });
    } catch (error) {
        store.dispatch({ type: 'PROFESSIONS_AI_SEARCH_ERROR', payload: error.message });
    }
};

const getPraktikumOpportunity = async (field, location, internshipType) => {
    // 1. Check Cache
    const CACHE_KEY = `praktikum_search_v2_${field}_${location}_${internshipType}`;
    const cachedResult = getCachedData(CACHE_KEY);
    if (cachedResult) {
        store.dispatch({ type: 'PRAKTIKUM_COMPANY_SEARCH_SUCCESS', payload: cachedResult });
        return;
    }

    store.dispatch({ type: 'PRAKTIKUM_COMPANY_SEARCH_START', payload: { field, location, internshipType } });
    try {
        const prompt = t('praktikumSearchPrompt').replace('{field}', field).replace('{location}', location).replace('{internshipType}', internshipType);
        
        const response = await callGenAI('gemini-3-flash-preview', {
            contents: prompt,
            config: { 
                responseMimeType: "application/json",
                tools: [{googleSearch: {}}]
            }
        });
        
        const cleanJson = response.text.replace(/```json/g, '').replace(/```/g, '').trim();
        const companies = JSON.parse(cleanJson);
        
        // 2. Save to Cache
        setCachedData(CACHE_KEY, companies);

        store.dispatch({ type: 'PRAKTIKUM_COMPANY_SEARCH_SUCCESS', payload: companies });
    } catch (e) {
        store.dispatch({ type: 'PRAKTIKUM_COMPANY_SEARCH_ERROR', payload: e.message });
    }
};

const generateInquiryEmail = async (userName, companyName, field, internshipType) => {
    // 1. Check Cache (Email content can be cached if parameters are identical)
    const CACHE_KEY = `email_gen_v2_${userName}_${companyName}_${field}_${internshipType}`;
    const cachedResult = getCachedData(CACHE_KEY);
    if (cachedResult) {
        store.dispatch({ type: 'PRAKTIKUM_EMAIL_GEN_SUCCESS', payload: cachedResult });
        return;
    }

    store.dispatch({ type: 'PRAKTIKUM_EMAIL_GEN_START' });
    try {
        const prompt = t('praktikumEmailPrompt')
            .replace('{userName}', userName)
            .replace('{companyName}', companyName)
            .replace('{field}', field)
            .replace('{internshipType}', internshipType);
            
        const response = await callGenAI('gemini-3-flash-preview', { contents: prompt });
        const emailText = response.text;

        // 2. Save to Cache
        setCachedData(CACHE_KEY, emailText);

        store.dispatch({ type: 'PRAKTIKUM_EMAIL_GEN_SUCCESS', payload: emailText });
    } catch (e) {
        store.dispatch({ type: 'PRAKTIKUM_EMAIL_GEN_ERROR', payload: e.message });
    }
};

const loadReportsFromLocalStorage = () => {
    store.dispatch({ type: 'REPORTS_LOAD_START' });
    try {
        const stored = localStorage.getItem('saved_reports');
        const reportList = stored ? JSON.parse(stored) : [];
        reportList.sort((a, b) => new Date(b.savedDate).getTime() - new Date(a.savedDate).getTime());
        store.dispatch({ type: 'REPORTS_LOAD_SUCCESS', payload: reportList });
    } catch (e) {
        store.dispatch({ type: 'REPORTS_LOAD_FAILURE', payload: e.message });
    }
};

const saveReportToLocalStorage = async (report) => {
    try {
        const stored = localStorage.getItem('saved_reports');
        const reportList = stored ? JSON.parse(stored) : [];
        const newReport = { 
            ...report, 
            id: report.id || 'report_' + Date.now() 
        };
        reportList.push(newReport);
        localStorage.setItem('saved_reports', JSON.stringify(reportList));
    } catch (e) {
        alert("Error saving report: " + e.message);
    }
};

const deleteReportFromLocalStorage = async (reportId) => {
    try {
        const stored = localStorage.getItem('saved_reports');
        if (stored) {
            let reportList = JSON.parse(stored);
            reportList = reportList.filter(r => r.id !== reportId);
            localStorage.setItem('saved_reports', JSON.stringify(reportList));
        }
        loadReportsFromLocalStorage();
    } catch (e) {
        alert("Error deleting report: " + e.message);
    }
};

const getAIResults = async () => {
  store.dispatch({ type: 'SET_VIEW_LOADING' });
  const state = store.getState();
  const schema = {
    type: Type.OBJECT,
    properties: {
      userName: { type: Type.STRING },
      personalitySummary: { type: Type.STRING },
      jobSuggestions: { 
          type: Type.ARRAY, 
          items: { 
              type: Type.OBJECT, 
              properties: { 
                  title: { type: Type.STRING }, 
                  description: { type: Type.STRING }, 
                  details: { type: Type.STRING },
                  whyThisFits: { type: Type.STRING },
                  nextSteps: { type: Type.STRING }
              }, 
              required: ["title", "description", "details", "whyThisFits", "nextSteps"] 
          } 
      },
      careerAdvice: { type: Type.STRING },
    },
    required: ["userName", "personalitySummary", "jobSuggestions", "careerAdvice"],
  };
  
  const questions = quizQuestions[state.currentLanguage];
  let formattedAnswers = '';
  Object.keys(state.userAnswersMap).forEach(key => {
      const q = questions.find(q => q.id === key);
      if (q) formattedAnswers += `${q.question}: ${state.userAnswersMap[key]}\n`;
  });

  try {
    const response = await callGenAI('gemini-3-flash-preview', {
        contents: `${t('promptIntro')}\n${formattedAnswers}\n\n${t('promptInstruction')}`,
        config: { 
            responseMimeType: "application/json", 
            responseSchema: schema, 
            systemInstruction: t('systemInstruction').replace('{name}', state.userName).replace('{age}', state.userAge) 
        }
    });

    const cleanJson = response.text.replace(/```json/g, '').replace(/```/g, '').trim();
    const resultJson = JSON.parse(cleanJson);
    resultJson.savedDate = new Date().toISOString();
    store.dispatch({ type: 'SET_ACTIVE_REPORT', payload: { report: resultJson, isNew: true } });
  } catch(error) {
    store.dispatch({ type: 'GENERATION_ERROR', payload: error.message });
  }
};

const renderApp = (state) => {
  stopSpeaking(); 
  
  headerTitle.textContent = t('headerTitle');
  footerText.textContent = t('footerText');
  renderLanguageSwitcher(state);
  renderHeaderActions(state);

  switch (state.currentView) {
    case 'quizIntro': renderQuizIntro(state); break;
    case 'quiz': renderQuiz(state); break;
    case 'loading': renderLoading(state.loadingMessage || t('loadingTitle'), t('loadingDesc')); break;
    case 'results': renderResults(state); break;
    case 'generationError': renderGenerationError(state); break;
    case 'professionsList': renderProfessionsList(state); break;
    case 'jobSearch': renderJobSearch(state); break;
    case 'resumeCreator': renderResumeCreator(state); break;
    case 'resumePreview': renderResumePreview(state); break;
    case 'praktikumIntro': renderPraktikumIntro(state); break;
    case 'praktikumSearch': renderPraktikumSearch(state); break;
    case 'savedResultsList': renderSavedResultsList(state); break;
    case 'adminLogin': renderAdminLogin(state); break;
    default: renderWelcome(state); break;
  }
};

function initEventListeners() {
    document.body.addEventListener('click', (e) => {
        const target = e.target as HTMLElement;
        const state = store.getState();

        // Language Switcher
        if (target.closest('.lang-btn-current')) {
            document.querySelector('.lang-switcher-dropdown')?.classList.toggle('open');
            return;
        }
        const langBtn = target.closest('.lang-option-btn') as HTMLElement;
        if (langBtn) {
            const lang = langBtn.dataset.lang;
            store.dispatch({ type: 'SET_LANGUAGE', payload: lang });
            return;
        }
        if (!target.closest('.lang-switcher-dropdown')) {
            document.querySelector('.lang-switcher-dropdown')?.classList.remove('open');
        }

        // Navigation
        if (target.closest('#header-title') || target.closest('#top-home-btn')) { store.dispatch({ type: 'NAVIGATE_HOME' }); return; }
        if (target.closest('#top-back-btn')) { store.dispatch({ type: 'NAVIGATE_BACK' }); return; }
        
        // Cards
        if (target.closest('#start-quiz-card') || target.closest('#start-quiz-now-btn')) { 
             if (state.currentView === 'welcome') store.dispatch({ type: 'NAVIGATE_TO_QUIZ_INTRO' }); 
             else store.dispatch({ type: 'START_QUIZ' });
             return; 
        }
        if (target.closest('#create-cv-card') || target.closest('#create-cv-btn')) { store.dispatch({ type: 'NAVIGATE_TO', payload: 'resumeCreator' }); return; }
        if (target.closest('#browse-professions-card')) { store.dispatch({ type: 'NAVIGATE_TO', payload: 'professionsList' }); return; }
        if (target.closest('#job-search-card')) { store.dispatch({ type: 'NAVIGATE_TO', payload: 'jobSearch' }); return; }
        if (target.closest('#praktikum-search-card')) { store.dispatch({ type: 'NAVIGATE_TO', payload: 'praktikumIntro' }); return; }
        if (target.closest('#start-praktikum-search-btn')) { store.dispatch({ type: 'NAVIGATE_TO', payload: 'praktikumSearch' }); return; }
        
        // Admin
        if (target.closest('#admin-login-btn')) { store.dispatch({ type: 'NAVIGATE_TO', payload: 'adminLogin' }); return; }
        if (target.closest('#view-reports-btn')) { 
             store.dispatch({ type: 'NAVIGATE_TO', payload: 'savedResultsList' });
             loadReportsFromLocalStorage();
             return; 
        }
        if (target.closest('#logout-btn')) { store.dispatch({ type: 'LOGOUT' }); return; }

        // Saved Results
        const viewDetailsBtn = target.closest('.view-details-btn') as HTMLElement;
        if (viewDetailsBtn) {
            const id = viewDetailsBtn.dataset.id;
            const result = state.savedResults.data.find(r => r.id === id);
            if (result) {
                store.dispatch({ type: 'SET_ACTIVE_REPORT', payload: { report: result, isNew: false } });
            }
            return;
        }
        const deleteBtn = target.closest('.delete-btn') as HTMLElement;
        if (deleteBtn) {
            if(confirm(t('confirmDeleteReport'))) {
                const id = deleteBtn.dataset.id;
                deleteReportFromLocalStorage(id);
            }
            return;
        }

        // Quiz logic
        const optionRow = target.closest('.option-text-row') as HTMLElement;
        if (optionRow) {
            document.querySelectorAll('.option-text-row.selected').forEach(b => b.classList.remove('selected'));
            optionRow.classList.add('selected');
            return;
        }
        if (target.closest('#next-btn')) { 
            const questions = quizQuestions[state.currentLanguage];
            const q = questions[state.currentQuestionIndex];
            let val = '';
            if (q.type === 'text' || q.type === 'number') {
                const inputEl = document.getElementById('quiz-input') as HTMLInputElement;
                val = inputEl ? inputEl.value : '';
            } else {
                const selectedOption = document.querySelector('.option-text-row.selected') as HTMLElement;
                val = selectedOption?.dataset.option || '';
            }
            
            if (val) {
                store.dispatch({ type: 'SET_USER_ANSWERS', payload: { 
                    answers: [...state.userAnswers], 
                    mapUpdate: { ...state.userAnswersMap, [q.id]: val },
                    name: q.id === 'name' ? val : state.userName,
                    age: q.id === 'age' ? val : state.userAge
                }});
                const next = getNextValidIndex(state.currentQuestionIndex, questions, { ...state.userAnswersMap, [q.id]: val });
                store.dispatch({ type: 'SET_QUESTION_INDEX', payload: next });
            }
            return;
        }
        if (target.closest('#finish-btn')) {
             getAIResults();
             return;
        }
        
        // Results Actions
        if (target.closest('#save-btn')) {
            saveReportToLocalStorage(state.activeReport);
            alert(t('reportSaved'));
            return;
        }
        if (target.closest('#print-btn')) {
            window.print();
            return;
        }

        // Search logic
        if (target.closest('#perform-job-search-btn')) {
            const title = (document.getElementById('job-title-input') as HTMLInputElement).value;
            const loc = (document.getElementById('job-location-input') as HTMLInputElement).value;
            const radius = (document.getElementById('radius-slider') as HTMLInputElement).value;
            if (title && loc) getLiveJobs(title, loc, radius);
            return;
        }
        if (target.closest('#ai-search-btn')) {
            const term = (document.getElementById('search-professions') as HTMLInputElement).value;
            if (term) performBerufenetSearch(term);
            return;
        }

        // Resume Builder
        const tplOption = target.closest('.template-option') as HTMLElement;
        if (tplOption) {
            const template = tplOption.dataset.template;
            store.dispatch({ type: 'SET_RESUME_TEMPLATE', payload: template });
            return;
        }
        if (target.closest('#add-exp-btn')) { store.dispatch({ type: 'ADD_RESUME_EXPERIENCE' }); return; }
        if (target.closest('#add-edu-btn')) { store.dispatch({ type: 'ADD_RESUME_EDUCATION' }); return; }
        
        const rmExpBtn = target.closest('.remove-exp-btn') as HTMLElement;
        if (rmExpBtn) {
            const id = rmExpBtn.dataset.id;
            store.dispatch({ type: 'REMOVE_RESUME_EXPERIENCE', payload: parseInt(id) });
            return;
        }
        const rmEduBtn = target.closest('.remove-edu-btn') as HTMLElement;
        if (rmEduBtn) {
            const id = rmEduBtn.dataset.id;
            store.dispatch({ type: 'REMOVE_RESUME_EDUCATION', payload: parseInt(id) });
            return;
        }
        if (target.closest('#generate-resume-btn')) { store.dispatch({ type: 'NAVIGATE_TO', payload: 'resumePreview' }); return; }
        if (target.closest('#edit-resume-btn')) { store.dispatch({ type: 'NAVIGATE_TO', payload: 'resumeCreator' }); return; }
        if (target.closest('#download-pdf-btn')) { window.print(); return; }

        // Praktikum
        if (target.closest('#find-companies-btn')) {
            const field = (document.getElementById('praktikum-field') as HTMLInputElement).value;
            const loc = (document.getElementById('praktikum-location') as HTMLInputElement).value;
            const type = (document.getElementById('praktikum-type') as HTMLInputElement).value;
            if (field && loc) getPraktikumOpportunity(field, loc, type);
            return;
        }
        const selCompBtn = target.closest('.select-company-btn') as HTMLElement;
        if (selCompBtn) {
            const index = selCompBtn.dataset.index;
            store.dispatch({ type: 'PRAKTIKUM_SELECT_COMPANY', payload: state.praktikumSearchState.companyList[index] });
            return;
        }
        if (target.closest('#generate-email-btn')) {
            const userName = (document.getElementById('user-fullname') as HTMLInputElement).value;
            if (!userName) { alert("Please enter your name"); return; }
            generateInquiryEmail(userName, state.praktikumSearchState.selectedCompany.name, state.praktikumSearchState.field, state.praktikumSearchState.internshipType);
            return;
        }
        if (target.closest('#reset-praktikum-btn')) {
            store.dispatch({ type: 'PRAKTIKUM_SELECT_COMPANY', payload: null });
            return;
        }
        if (target.closest('#copy-email-btn')) {
            navigator.clipboard.writeText(state.praktikumSearchState.generatedEmail);
            alert(t('copied'));
            return;
        }

        const readBtn = target.closest('.read-text-btn') as HTMLElement;
        if (readBtn) {
            const textToRead = readBtn.dataset.text;
            if(textToRead) speakText(textToRead);
            return;
        }
        
        const mic = target.closest('.mic-btn') as HTMLElement;
        if (mic) {
            const inputId = mic.dataset.target;
            startDictation(inputId);
            return;
        }
    });

    document.body.addEventListener('input', (e) => {
        const target = e.target as HTMLInputElement;
        if (target.id === 'radius-slider') {
            document.getElementById('radius-value').textContent = target.value;
        }
        
        // Resume Inputs
        if (target.classList.contains('resume-input')) {
            store.dispatch({ type: 'UPDATE_RESUME_FIELD', payload: { field: target.dataset.field, value: target.value } }, { silent: true });
        }
        if (target.classList.contains('resume-exp-input')) {
            store.dispatch({ type: 'UPDATE_RESUME_EXPERIENCE', payload: { id: parseInt(target.dataset.id), field: target.dataset.field, value: target.value } }, { silent: true });
        }
        if (target.classList.contains('resume-edu-input')) {
            store.dispatch({ type: 'UPDATE_RESUME_EDUCATION', payload: { id: parseInt(target.dataset.id), field: target.dataset.field, value: target.value } }, { silent: true });
        }
    });
    
    document.body.addEventListener('submit', (e) => {
        const target = e.target as HTMLElement;
        if (target.id === 'login-form') {
            e.preventDefault();
            const username = (document.getElementById('username') as HTMLInputElement).value;
            const password = (document.getElementById('password') as HTMLInputElement).value;
            if (username === 'admin' && password === 'admin') {
                store.dispatch({ type: 'LOGIN_SUCCESS' });
            } else {
                store.dispatch({ type: 'LOGIN_FAIL', payload: t('invalidCredentials') });
            }
        }
    });
}

const initApp = () => {
    if (!process.env.API_KEY) {
        root.innerHTML = `<div class="container error-container"><p class="error-message">API Key Missing</p></div>`;
        return;
    }
    store.subscribe(renderApp);
    initEventListeners();
    renderApp(store.getState());
};

initApp();
