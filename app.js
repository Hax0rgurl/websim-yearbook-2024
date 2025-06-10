import React, { useState, useEffect, useRef } from 'react';
import { createRoot } from 'react-dom/client';
import { WebsimSocket, useQuery } from '@websim/use-query';

const TOTAL_PAGES = 45;
const SLOTS_PER_PAGE = 25; 

const PAGE_STRUCTURE = {
  0: 'cover',
  1: 'contents',
  45: 'back-cover'
};

const SECTIONS = {
  'Senior Photos': { start: 2, end: 10 },
  'Junior Photos': { start: 11, end: 19 },
  'Sophomore Photos': { start: 20, end: 28 },
  'Freshman Photos': { start: 29, end: 37 },
  'Autographs': { start: 38, end: 44 }
};

let roomInstance = null;

// Create room with enhanced error handling
function createRoom() {
  if (roomInstance) return roomInstance;
  
  roomInstance = new WebsimSocket({
    schema: {
      student: {
        id: "uuid",
        name: "text",
        nickname: "text", 
        grade: "text",
        quote: "text",
        photo_url: "text",
        page: "integer",
        slot: "integer",
        join_date: "text",
        best_project_id: "text",
        best_project_title: "text",
        project_grade: "text",
      },
      autograph: {
        id: "uuid",
        username: "text",
        message: "text",
        color: "text",
        size: "integer",
        font: "text",
        rotation: "integer",
        x: "numeric",
        y: "numeric",
        page: "integer",
      },
      showcase: {
        id: "uuid",
        project_id: "text",
        project_title: "text",
        project_description: "text",
        project_thumbnail: "text",
        creator_username: "text",
        page: "integer",
        slot: "integer",
        section: "text",
      }
    }
  });
  
  return roomInstance;
}

const room = createRoom();

// Enhanced retry utility with circuit breaker
async function retryOperation(operation, maxRetries = 3, baseDelay = 500, timeout = 8000) {
  let lastError;
  
  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      // Add timeout wrapper
      const result = await Promise.race([
        operation(),
        new Promise((_, reject) => 
          setTimeout(() => reject(new Error('Operation timeout')), timeout)
        )
      ]);
      return result;
    } catch (error) {
      lastError = error;
      console.warn(`Operation failed (attempt ${attempt}/${maxRetries}):`, error.message);
      
      if (attempt === maxRetries) {
        throw lastError;
      }
      
      // Exponential backoff with jitter
      const delay = baseDelay * Math.pow(1.5, attempt - 1) + Math.random() * 100;
      await new Promise(resolve => setTimeout(resolve, Math.min(delay, 3000)));
    }
  }
  
  throw lastError;
}

function getGradeFromJoinDate(joinDateIso) {
  if (!joinDateIso) return null;
  const date = new Date(joinDateIso);
  const sept2 = new Date('2024-09-02T23:59:59.999Z');
  const sept3 = new Date('2024-09-03T00:00:00.000Z');
  const dec20 = new Date('2024-12-20T23:59:59.999Z');
  const dec21 = new Date('2024-12-21T00:00:00.000Z');
  const mar7 = new Date('2025-03-07T23:59:59.999Z');
  const mar8 = new Date('2025-03-08T00:00:00.000Z');
  const jun1 = new Date('2025-06-01T23:59:59.999Z');
  if (date <= sept2) return 'Senior';
  if (date >= sept3 && date <= dec20) return 'Junior';
  if (date >= dec21 && date <= mar7) return 'Sophomore';
  if (date >= mar8 && date <= jun1) return 'Freshman';
  return null;
}

function App() {
  const [currentPage, setCurrentPage] = useState(0);
  const [isFlipping, setIsFlipping] = useState(false);
  const [showModal, setShowModal] = useState(false);
  const [editingStudent, setEditingStudent] = useState(null);
  const [selectedSlot, setSelectedSlot] = useState(null);
  const [notification, setNotification] = useState(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [userProjects, setUserProjects] = useState([]);
  const [currentUser, setCurrentUser] = useState(null);
  const [creatorUsername, setCreatorUsername] = useState(null);
  const [joinDateFromApi, setJoinDateFromApi] = useState(null);
  const [showAutographControls, setShowAutographControls] = useState(false);
  const [autographData, setAutographData] = useState({
    message: '',
    color: '#1E3A8A',
    size: 16,
    font: 'Brush Script MT',
    rotation: 0
  });
  const [editingAutograph, setEditingAutograph] = useState(null);
  const [editPosition, setEditPosition] = useState({ x: 0, y: 0 });
  const [flipDirection, setFlipDirection] = useState('next');
  const [roomInitialized, setRoomInitialized] = useState(false);
  const [connectionRetries, setConnectionRetries] = useState(0);
  const [isReconnecting, setIsReconnecting] = useState(false);
  const [lastDataFetch, setLastDataFetch] = useState(0);
  const maxConnectionRetries = 5;
  const initAttemptRef = useRef(0);
  const mountedRef = useRef(true);

  // Enhanced initialization with better error handling
  useEffect(() => {
    mountedRef.current = true;
    let initTimeout;
    
    async function initializeRoom() {
      if (!mountedRef.current) return;
      
      try {
        setIsReconnecting(true);
        initAttemptRef.current++;
        
        console.log(`Initializing room (attempt ${initAttemptRef.current})...`);
        
        // Reset room if this is a retry
        if (initAttemptRef.current > 1) {
          roomInstance = null;
          const newRoom = createRoom();
          Object.assign(room, newRoom);
        }
        
        // Initialize with timeout
        initTimeout = setTimeout(() => {
          throw new Error('Room initialization timeout');
        }, 10000);
        
        await room.initialize();
        clearTimeout(initTimeout);
        
        if (mountedRef.current) {
          console.log('Room initialized successfully');
          setRoomInitialized(true);
          setConnectionRetries(0);
          setIsReconnecting(false);
          setLastDataFetch(Date.now());
        }
      } catch (error) {
        clearTimeout(initTimeout);
        console.error(`Room initialization failed:`, error);
        
        if (mountedRef.current) {
          setConnectionRetries(initAttemptRef.current);
          
          if (initAttemptRef.current < maxConnectionRetries) {
            const delay = Math.min(1000 * Math.pow(2, initAttemptRef.current - 1), 8000);
            setTimeout(initializeRoom, delay);
          } else {
            console.error('Max initialization attempts reached');
            setIsReconnecting(false);
            setRoomInitialized(true); // Allow app to continue
            showNotification?.('Connection issues detected. Some features may be limited.', 'error');
          }
        }
      }
    }
    
    if (!roomInitialized) {
      initAttemptRef.current = 0;
      initializeRoom();
    }
    
    return () => {
      mountedRef.current = false;
      clearTimeout(initTimeout);
    };
  }, [roomInitialized]);

  // Enhanced data queries with better error handling
  const studentsQuery = useQuery(roomInitialized ? room.collection('student') : null);
  const autographsQuery = useQuery(roomInitialized ? room.collection('autograph') : null);
  const showcasesQuery = useQuery(roomInitialized ? room.collection('showcase') : null);

  const students = studentsQuery?.data || [];
  const autographs = autographsQuery?.data || [];
  const showcases = showcasesQuery?.data || [];
  const studentsLoading = studentsQuery?.loading ?? true;
  const autographsLoading = autographsQuery?.loading ?? true;
  const showcasesLoading = showcasesQuery?.loading ?? true;

  // Enhanced connection monitoring
  useEffect(() => {
    if (!roomInitialized) return;
    
    const checkConnection = () => {
      const now = Date.now();
      const timeSinceLastFetch = now - lastDataFetch;
      
      // If no data updates for too long, attempt reconnection
      if (timeSinceLastFetch > 30000 && !isReconnecting) {
        console.log('Connection appears stale, attempting to reconnect...');
        setRoomInitialized(false);
      }
    };
    
    const interval = setInterval(checkConnection, 10000);
    return () => clearInterval(interval);
  }, [roomInitialized, lastDataFetch, isReconnecting]);

  // Update last fetch time when data changes
  useEffect(() => {
    if (students.length > 0 || autographs.length > 0 || showcases.length > 0) {
      setLastDataFetch(Date.now());
    }
  }, [students.length, autographs.length, showcases.length]);

  // Enhanced visibility change handler
  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible' && roomInitialized) {
        const timeSinceLastFetch = Date.now() - lastDataFetch;
        if (timeSinceLastFetch > 15000) {
          console.log('Page became visible, refreshing connection...');
          setRoomInitialized(false);
        }
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => document.removeEventListener('visibilitychange', handleVisibilityChange);
  }, [roomInitialized, lastDataFetch]);

  // Add loading state debug info
  useEffect(() => {
    if (roomInitialized) {
      console.log('Room initialized. Data status:', {
        students: students?.length || 0,
        autographs: autographs?.length || 0,
        showcases: showcases?.length || 0,
        studentsLoading,
        autographsLoading,
        showcasesLoading
      });
    }
  }, [roomInitialized, students, autographs, showcases, studentsLoading, autographsLoading, showcasesLoading]);

  useEffect(() => {
    async function fetchCreator() {
      try {
        const creator = await window.websim.getCreatedBy?.();
        setCreatorUsername(creator?.username ?? null);
      } catch (error) {
        setCreatorUsername(null);
      }
    }
    fetchCreator();
  }, []);

  useEffect(() => {
    async function loadUser() {
      try {
        const user = await window.websim.getCurrentUser();
        setCurrentUser(user);
        if (user?.username) {
          const res = await fetch(`/api/v1/users/${user.username}`);
          if (res.ok) {
            const { user: apiUser } = await res.json();
            setJoinDateFromApi(apiUser?.created_at || null);
          }
          const pjres = await fetch(`/api/v1/users/${user.username}/projects?posted=true`);
          const pjdata = await pjres.json();
          setUserProjects(pjdata.projects?.data || []);
        }
      } catch (error) {
        setJoinDateFromApi(null);
        setUserProjects([]);
        console.error('Error loading user data:', error);
      }
    }
    loadUser();
  }, []);

  useEffect(() => {
    if (notification) {
      const timer = setTimeout(() => setNotification(null), 3000);
      return () => clearTimeout(timer);
    }
  }, [notification]);

  const showNotification = (message, type = 'success') => {
    setNotification({ message, type });
  };

  const getStudentsForPage = (pageNum) => {
    return (students?.filter(student => Number(student.page) === Number(pageNum)) || []);
  };

  const getStudentAtSlot = (pageNum, slotNum) => {
    return students?.find(student => Number(student.page) === Number(pageNum) && Number(student.slot) === Number(slotNum));
  };

  const getShowcasesForPage = (pageNum) => {
    return (showcases?.filter(showcase => Number(showcase.page) === Number(pageNum)) || []);
  };

  const getShowcaseAtSlot = (pageNum, slotNum) => {
    return showcases?.find(showcase => Number(showcase.page) === Number(pageNum) && Number(showcase.slot) === Number(slotNum));
  };

  // Enhanced slot click handler with better error handling
  const handleSlotClick = async (pageNum, slotNum) => {
    try {
      if (!roomInitialized) {
        showNotification('Connection not ready. Please wait...', 'error');
        return;
      }
      
      const existingStudent = getStudentAtSlot(pageNum, slotNum);
      if (existingStudent) {
        setEditingStudent(existingStudent);
        setSelectedSlot(null);
      } else {
        setEditingStudent(null);
        setSelectedSlot({ page: pageNum, slot: slotNum });
      }
      setShowModal(true);
    } catch (error) {
      console.error('Error handling slot click:', error);
      showNotification('Failed to open editor. Please try again.', 'error');
    }
  };

  const handleShowcaseSlotClick = (pageNum, slotNum) => {
    const existingShowcase = getShowcaseAtSlot(pageNum, slotNum);
    if (existingShowcase) {
      setEditingStudent(existingShowcase);
      setSelectedSlot(null);
    } else {
      setEditingStudent(null);
      setSelectedSlot({ page: pageNum, slot: slotNum });
    }
    setShowModal(true);
  };

  const handlePageFlip = (direction) => {
    if (isFlipping) return;
    setFlipDirection(direction);
    let newPage;
    if (direction === 'next') {
      if (currentPage === 0) {
        newPage = 1;
      } else {
        newPage = Math.min(currentPage + 2, TOTAL_PAGES - 1);
      }
    } else {
      if (currentPage === 1) {
        newPage = 0;
      } else {
        newPage = Math.max(currentPage - 2, 1);
      }
    }
    if (newPage !== currentPage) {
      setIsFlipping(true);
      setTimeout(() => {
        setCurrentPage(newPage);
        setIsFlipping(false);
      }, 800);
    }
  };

  const jumpToSection = (sectionName) => {
    const section = SECTIONS[sectionName];
    if (section) {
      setCurrentPage(section.start);
    }
  };

  const jumpToContents = () => {
    setCurrentPage(1);
  };

  const jumpToUserSection = () => {
    if (!joinDateFromApi) return;
    const grade = getGradeFromJoinDate(joinDateFromApi);
    if (grade === 'Senior') setCurrentPage(2);
    else if (grade === 'Junior') setCurrentPage(11);
    else if (grade === 'Sophomore') setCurrentPage(20);
    else if (grade === 'Freshman') setCurrentPage(29);
  };

  const handleCornerClick = (direction) => {
    handlePageFlip(direction);
  };

  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === "ArrowLeft") handlePageFlip('prev');
      if (e.key === "ArrowRight") handlePageFlip('next');
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  // Enhanced clear function with better error handling
  async function clearAllStudents() {
    if (!roomInitialized) {
      showNotification('Connection not ready. Please wait...', 'error');
      return;
    }
    
    if (!students || students.length === 0) {
      showNotification('No students to clear.', 'success');
      return;
    }
    if (!window.confirm('Are you sure you want to clear ALL yearbook slots? This cannot be undone!')) {
      return;
    }
    
    let clearedCount = 0;
    let errorCount = 0;
    
    const batchSize = 3; // Reduced batch size
    for (let i = 0; i < students.length; i += batchSize) {
      const batch = students.slice(i, i + batchSize);
      
      await Promise.all(batch.map(async (student) => {
        try {
          await retryOperation(async () => {
            return await room.collection('student').delete(student.id);
          }, 2, 1000, 5000); // Reduced retries and timeout
          clearedCount++;
        } catch (error) {
          console.error(`Failed to delete student ${student.id}:`, error);
          errorCount++;
        }
      }));
      
      // Longer delay between batches
      await new Promise(resolve => setTimeout(resolve, 300));
    }
    
    if (errorCount === 0) {
      showNotification(`Successfully cleared all ${clearedCount} yearbook slots!`, 'success');
    } else if (clearedCount > 0) {
      showNotification(`Cleared ${clearedCount} slots, ${errorCount} failed. You may not have permission to delete some entries.`, 'error');
    } else {
      showNotification('No slots were cleared. You may not have permission to delete any entries.', 'error');
    }
  }

  const renderCurrentView = () => {
    if (currentPage === 0) {
      return <CoverPage />;
    }
    if (currentPage === 1) {
      return <ContentsPage onSectionClick={jumpToSection} />;
    }
    if (currentPage >= 38 && currentPage <= 44) {
      const leftPage = currentPage;
      const rightPage = currentPage + 1;
      return (
        <div className="yearbook-spread-2page">
          <AutographPage
            pageNum={leftPage}
            autographs={autographs?.filter(a => a.page === leftPage) || []}
            position="left"
            onCornerClick={() => handleCornerClick('prev')}
            showControls={showAutographControls}
            setShowControls={setShowAutographControls}
            autographData={autographData}
            setAutographData={setAutographData}
            currentUser={currentUser}
            editingAutograph={editingAutograph}
            setEditingAutograph={setEditingAutograph}
            editPosition={editPosition}
            setEditPosition={setEditPosition}
            flipDirection={flipDirection}
            isFlipping={isFlipping && flipDirection === 'prev'}
          />
          <div className="book-spine" />
          <AutographPage
            pageNum={rightPage}
            autographs={autographs?.filter(a => a.page === rightPage) || []}
            position="right"
            onCornerClick={() => handleCornerClick('next')}
            showControls={showAutographControls}
            setShowControls={setShowAutographControls}
            autographData={autographData}
            setAutographData={setAutographData}
            currentUser={currentUser}
            editingAutograph={editingAutograph}
            setEditingAutograph={setEditingAutograph}
            editPosition={editPosition}
            setEditPosition={setEditPosition}
            flipDirection={flipDirection}
            isFlipping={isFlipping && flipDirection === 'next'}
          />
        </div>
      );
    }
    const leftPage = currentPage;
    const rightPage = currentPage + 1;
    return (
      <div className="yearbook-spread-2page">
        <YearbookPage
          pageNum={leftPage}
          students={getStudentsForPage(leftPage)}
          onSlotClick={handleSlotClick}
          isFlipping={isFlipping && flipDirection === 'prev'}
          position="left"
          onCornerClick={() => handleCornerClick('prev')}
          currentUser={currentUser}
          creatorUsername={creatorUsername}
          flipDirection={flipDirection}
        />
        <div className="book-spine" />
        <YearbookPage
          pageNum={rightPage}
          students={getStudentsForPage(rightPage)}
          onSlotClick={handleSlotClick}
          isFlipping={isFlipping && flipDirection === 'next'}
          position="right"
          onCornerClick={() => handleCornerClick('next')}
          currentUser={currentUser}
          creatorUsername={creatorUsername}
          flipDirection={flipDirection}
        />
      </div>
    );
  };

  // Enhanced global error handler
  useEffect(() => {
    const handleRejection = (e) => {
      console.error('Unhandled promise rejection:', e.reason);
      
      const errorMessage = e.reason?.message || '';
      
      if (errorMessage.includes('timeout') || errorMessage.includes('Request timed out')) {
        showNotification('Connection timeout. Reconnecting...', 'error');
        
        // Reset connection state
        if (!isReconnecting) {
          setRoomInitialized(false);
        }
      } else if (errorMessage.includes('network') || errorMessage.includes('fetch')) {
        showNotification('Network error. Please check your connection.', 'error');
      } else {
        showNotification('Request failed. Please try again.', 'error');
      }
      
      e.preventDefault();
    };
    
    window.addEventListener('unhandledrejection', handleRejection);
    return () => window.removeEventListener('unhandledrejection', handleRejection);
  }, [isReconnecting]);

  return (
    <div className="yearbook-container">
      {/* Connection status indicator */}
      {isReconnecting && (
        <div style={{
          position: 'fixed',
          top: '20px',
          left: '50%',
          transform: 'translateX(-50%)',
          background: '#f59e0b',
          color: 'white',
          padding: '0.8rem 1.5rem',
          borderRadius: '8px',
          zIndex: 1003,
          boxShadow: '0 4px 12px rgba(0,0,0,0.15)'
        }}>
          Reconnecting... ({connectionRetries}/{maxConnectionRetries})
        </div>
      )}

      {currentUser?.username === 'Quhope' && (
        <div style={{position:'absolute', top:'30px', right:'30px', zIndex:1212}}>
          <button
            className="btn btn-secondary"
            style={{padding:'0.6rem 1.4rem', background:'#e53e3e', color:'white', fontWeight:'bold', border:'2px solid #b91c1c'}}
            title="Clear all yearbook slots"
            onClick={clearAllStudents}
          >
            CLEAR YEARBOOK
          </button>
        </div>
      )}

      {renderCurrentView()}

      {showAutographControls && (
        <div className="autograph-controls active">
          <div className="control-group">
            <label>Color:</label>
            <input
              type="color"
              className="color-picker"
              value={autographData.color}
              onChange={(e) => setAutographData(prev => ({...prev, color: e.target.value}))}
            />
          </div>
          <div className="control-group">
            <label>Size:</label>
            <input
              type="range"
              className="size-slider"
              min="12"
              max="32"
              value={autographData.size}
              onChange={(e) => setAutographData(prev => ({...prev, size: parseInt(e.target.value)}))}
            />
            <span>{autographData.size}px</span>
          </div>
          <div className="control-group">
            <label>Font:</label>
            <select
              className="font-select"
              value={autographData.font}
              onChange={(e) => setAutographData(prev => ({...prev, font: e.target.value}))}
            >
              <option value="Brush Script MT">Brush Script</option>
              <option value="Lucida Handwriting">Handwriting</option>
              <option value="Segoe Script">Segoe Script</option>
              <option value="Freestyle Script">Freestyle</option>
            </select>
          </div>
          <div className="control-group">
            <label>Rotation:</label>
            <input
              type="range"
              className="size-slider"
              min="-45"
              max="45"
              value={autographData.rotation}
              onChange={(e) => setAutographData(prev => ({...prev, rotation: parseInt(e.target.value)}))}
            />
            <span>{autographData.rotation}°</span>
          </div>
          <input
            type="text"
            placeholder="Type your message..."
            value={autographData.message}
            onChange={(e) => setAutographData(prev => ({...prev, message: e.target.value}))}
            style={{padding: '0.5rem', border: '1px solid var(--border)', borderRadius: '4px'}}
          />
          <button
            className="btn btn-secondary"
            onClick={() => setShowAutographControls(false)}
          >
            Done
          </button>
        </div>
      )}

      <div className="navigation">
        <button
          className="nav-btn"
          onClick={() => handlePageFlip('prev')}
          disabled={currentPage === 0}
        >
          ← Previous
        </button>
        <button
          className="nav-btn contents-btn"
          onClick={jumpToContents}
        >
          Contents
        </button>
        <div className="page-indicator">
          {currentPage === 0 ? 'Cover' : 
           currentPage === 1 ? 'Contents' :
           `Pages ${currentPage}-${currentPage + 1} of ${TOTAL_PAGES}`}
        </div>
        <button
          className="nav-btn"
          onClick={() => handlePageFlip('next')}
          disabled={currentPage >= TOTAL_PAGES - 1}
        >
          Next →
        </button>
      </div>

      {showModal && (
        <StudentModal
          student={editingStudent}
          slot={selectedSlot}
          userProjects={userProjects}
          currentUser={currentUser}
          joinDateFromApi={joinDateFromApi}
          isShowcase={false}
          onClose={() => {
            setShowModal(false);
            setEditingStudent(null);
            setSelectedSlot(null);
          }}
          onSave={(studentData) => {
            setShowModal(false);
            setEditingStudent(null);
            setSelectedSlot(null);
            showNotification('Entry saved successfully!');
          }}
          onDelete={(student) => {
            setShowModal(false);
            setEditingStudent(null);
            showNotification('Entry removed successfully!');
          }}
          onJumpToSection={jumpToUserSection}
        />
      )}

      {notification && (
        <div className={`notification ${notification.type}`}>
          {notification.message}
        </div>
      )}
    </div>
  );
}

function CoverPage() {
  return (
    <div className="cover-page">
      <div className="cover-badge">2025</div>
      <h1 className="cover-title">WEBSIM<br />CLASS OF 2025</h1>
      <p className="cover-subtitle">Building the Future, One Project at a Time</p>
    </div>
  );
}

function ContentsPage({ onSectionClick }) {
  const contents = [
    { title: "Reader's Note", page: 1 },
    { title: "Table of Contents", page: 1 },
    { title: "Senior Photos", page: "2-10" },
    { title: "Junior Photos", page: "11-19" },
    { title: "Sophomore Photos", page: "20-28" },
    { title: "Freshman Photos", page: "29-37" },
    { title: "Autographs", page: "38-44" },
    { title: "Back Cover", page: 45 }
  ];
  return (
    <div className="contents-page">
      <h2 className="contents-header">WEBSIM CLASS OF 2025</h2>
      <div className="editors-note">
        <h3>A Message from the Editors</h3>
        <p>
          This book highlights the great achievements of Websim users who have joined before June 1st, 2025. 
          Claim your spot out of the 1,000 spaces in the yearbook. Choose your photo, username, nickname, 
          quote, and best project to give everybody an idea of who you are.
        </p>
      </div>
      <div className="table-of-contents">
        <h3>TABLE OF CONTENTS</h3>
        <ul className="contents-list">
          {contents.map((item, index) => (
            <li 
              key={index} 
              className="contents-item"
              onClick={() => onSectionClick(item.title)}
            >
              <span>{item.title}</span>
              <span>{item.page}</span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

function YearbookPage({ pageNum, students, onSlotClick, isFlipping, position, onCornerClick, currentUser, creatorUsername, flipDirection }) {
  const getPageTitle = (pageNum) => {
    if (pageNum >= 2 && pageNum <= 10) return 'SENIOR CLASS';
    if (pageNum >= 11 && pageNum <= 19) return 'JUNIOR CLASS';
    if (pageNum >= 20 && pageNum <= 28) return 'SOPHOMORE CLASS';
    if (pageNum >= 29 && pageNum <= 37) return 'FRESHMAN CLASS';
    return '';
  };

  const getStudentAtSlot = (slotNum) => students.find(student => Number(student.slot) === Number(slotNum));

  const handleDeleteStudent = async (student) => {
    if (window.confirm(`Are you sure you want to delete ${student.name}?`)) {
      try {
        await retryOperation(async () => {
          return await room.collection('student').delete(student.id);
        }, 2, 1000, 5000);
      } catch (error) {
        console.error('Error deleting student:', error);
        showNotification?.('Failed to delete student. Please try again.', 'error');
      }
    }
  };

  return (
    <div className={`yearbook-page ${isFlipping ? `flipping ${flipDirection}` : ''} ${position}`}>
      <div className={`page-number ${position}`}>
        {pageNum}
      </div>
      {onCornerClick && (
        <div 
          className={`page-corner-nav ${position}`}
          onClick={onCornerClick}
        />
      )}
      <div className="page-header">
        <h2>{getPageTitle(pageNum)}</h2>
      </div>
      <div className="student-grid">
        {Array.from({ length: SLOTS_PER_PAGE }, (_, i) => {
          const student = getStudentAtSlot(i);
          return (
            <StudentSlot
              key={i}
              student={student}
              onClick={() => onSlotClick(pageNum, i)}
              currentUser={currentUser}
              creatorUsername={creatorUsername}
              onDelete={handleDeleteStudent}
            />
          );
        })}
      </div>
    </div>
  );
}

function StudentSlot({ student, onClick, currentUser, creatorUsername, onDelete }) {
  if (!student) {
    return (
      <div className="student-slot" onClick={onClick}>
        <div className="empty-slot-content">
          <div className="add-icon">+</div>
          <div>Claim Spot</div>
        </div>
      </div>
    );
  }

  const canDelete = currentUser?.username === 'Quhope';
  
  const handleProjectClick = async (e, projectId) => {
    if (projectId) {
      e.stopPropagation();
      try {
        window.open(`https://websim.com/p/${projectId}`, '_blank');
      } catch (error) {
        console.error('Error opening project:', error);
      }
    }
  };

  return (
    <div className="student-slot filled" onClick={onClick}>
      {canDelete && (
        <div className="slot-actions">
          <button
            className="action-btn"
            onClick={(e) => {
              e.stopPropagation();
              onDelete(student);
            }}
            title="Delete student"
          >
            ×
          </button>
        </div>
      )}
      <div className="photo-aspect-3x4">
        <img
          src={student.photo_url}
          alt={student.name}
          className="student-photo"
        />
      </div>
      <div className="student-info">
        <div className="student-name">
          {student.nickname ? `${student.name} (${student.nickname})` : student.name}
        </div>
        <div className="student-grade">{student.grade}</div>
        <div className="student-quote" title={student.quote}>
          "{student.quote?.length > 25
            ? student.quote.slice(0, 23) + '…'
            : student.quote}"
        </div>
        {student.best_project_title && (
          <div 
            className="student-project" 
            style={{fontSize: '0.45em', color: 'var(--secondary)', cursor: 'pointer'}}
            onClick={(e) => handleProjectClick(e, student.best_project_id)}
            title="Click to view project"
          >
            {student.best_project_title}
          </div>
        )}
      </div>
    </div>
  );
}

function AutographPage({ pageNum, autographs, position, onCornerClick,
  showControls, setShowControls, autographData, setAutographData,
  currentUser, editingAutograph, setEditingAutograph,
  editPosition, setEditPosition, flipDirection, isFlipping
}) {
  // Enhanced page click handler with better error handling
  const handlePageClick = async (e) => {
    try {
      if (editingAutograph) {
        setEditingAutograph(null);
        return;
      }
      if (!currentUser || autographData.message.trim() === '') {
        setShowControls(true);
        return;
      }
      const rect = e.currentTarget.getBoundingClientRect();
      const x = ((e.clientX - rect.left) / rect.width) * 100;
      const y = ((e.clientY - rect.top) / rect.height) * 100;

      await retryOperation(async () => {
        return await room.collection('autograph').upsert({
          username: currentUser.username,
          message: autographData.message,
          color: autographData.color,
          size: autographData.size,
          font: autographData.font,
          rotation: autographData.rotation,
          x,
          y,
          page: pageNum
        });
      }, 2, 1000, 5000);
      
      // Clear input and hide controls on success
      setAutographData(prev => ({ ...prev, message: '' }));
      setShowControls(false);
    } catch (error) {
      console.error('Error saving autograph:', error);
      showNotification?.('Failed to save autograph. Please try again.', 'error');
    }
  };

  // Enhanced save edit handler
  const handleSaveEdit = async () => {
    try {
      await retryOperation(async () => {
        return await room.collection('autograph').upsert({
          id: editingAutograph.id,
          username: editingAutograph.username,
          message: editingAutograph.editMessage,
          color: editingAutograph.editColor,
          size: editingAutograph.editSize,
          font: editingAutograph.editFont,
          rotation: editingAutograph.editRotation,
          x: editingAutograph.x,
          y: editingAutograph.y,
          page: editingAutograph.page
        });
      }, 2, 1000, 5000);
      setEditingAutograph(null);
    } catch (error) {
      console.error('Error updating autograph:', error);
      showNotification?.('Failed to update autograph. Please try again.', 'error');
    }
  };

  const handleDeleteAutograph = async () => {
    try {
      await retryOperation(async () => {
        return await room.collection('autograph').delete(editingAutograph.id);
      }, 2, 1000, 5000);
      setEditingAutograph(null);
    } catch (error) {
      console.error('Error deleting autograph:', error);
      showNotification?.('Failed to delete autograph. Please try again.', 'error');
    }
  };

  return (
    <>
      <div className={`yearbook-page ${position}`}>
        <div className={`page-number ${position}`}>
          {pageNum}
        </div>
        {onCornerClick && (
          <div 
            className={`page-corner-nav ${position}`}
            onClick={onCornerClick}
          />
        )}
        <div className="page-header">
          <h2>AUTOGRAPHS</h2>
        </div>
        <div className="autograph-container" onClick={handlePageClick}>
          {autographs.map((autograph) => (
            <div
              key={autograph.id}
              className={`autograph-signature ${editingAutograph?.id === autograph.id ? 'editing' : ''}`}
              style={{
                left: `${autograph.x}%`,
                top: `${autograph.y}%`,
                color: autograph.color,
                fontSize: `${autograph.size}px`,
                fontFamily: autograph.font,
                transform: `rotate(${autograph.rotation || 0}deg)`
              }}
              onClick={(e) => handleAutographClick(e, autograph)}
              title={`By ${autograph.username} - Click to edit`}
            >
              {autograph.message}
            </div>
          ))}
        </div>
      </div>
      
      {editingAutograph && (
        <div 
          className="autograph-edit-controls"
          style={{
            left: editPosition.x,
            top: editPosition.y
          }}
        >
          <div className="edit-control-group">
            <label>Message:</label>
            <input
              type="text"
              value={editingAutograph.editMessage}
              onChange={(e) => setEditingAutograph(prev => ({...prev, editMessage: e.target.value}))}
              style={{flex: 1, padding: '0.3rem', border: '1px solid var(--border)', borderRadius: '4px'}}
            />
          </div>
          <div className="edit-control-group">
            <label>Color:</label>
            <input
              type="color"
              className="color-picker"
              value={editingAutograph.editColor}
              onChange={(e) => setEditingAutograph(prev => ({...prev, editColor: e.target.value}))}
            />
          </div>
          <div className="edit-control-group">
            <label>Size:</label>
            <input
              type="range"
              className="size-slider"
              min="12"
              max="32"
              value={editingAutograph.editSize}
              onChange={(e) => setEditingAutograph(prev => ({...prev, editSize: parseInt(e.target.value)}))}
            />
            <span>{editingAutograph.editSize}px</span>
          </div>
          <div className="edit-control-group">
            <label>Font:</label>
            <select
              className="font-select"
              value={editingAutograph.editFont}
              onChange={(e) => setEditingAutograph(prev => ({...prev, editFont: e.target.value}))}
            >
              <option value="Brush Script MT">Brush Script</option>
              <option value="Lucida Handwriting">Handwriting</option>
              <option value="Segoe Script">Segoe Script</option>
              <option value="Freestyle Script">Freestyle</option>
            </select>
          </div>
          <div className="edit-control-group">
            <label>Rotation:</label>
            <input
              type="range"
              className="size-slider"
              min="-45"
              max="45"
              value={editingAutograph.editRotation}
              onChange={(e) => setEditingAutograph(prev => ({...prev, editRotation: parseInt(e.target.value)}))}
            />
            <span>{editingAutograph.editRotation}°</span>
          </div>
          <div className="edit-actions">
            <button className="edit-btn save" onClick={handleSaveEdit}>Save</button>
            <button className="edit-btn cancel" onClick={() => setEditingAutograph(null)}>Cancel</button>
            <button className="edit-btn delete" onClick={handleDeleteAutograph}>Delete</button>
          </div>
        </div>
      )}
    </>
  );
}

function StudentModal({
  student,
  slot,
  userProjects,
  currentUser,
  joinDateFromApi,
  isShowcase,
  onClose,
  onSave,
  onDelete,
  onJumpToSection
}) {
  const initialJoinDate = (student?.join_date) ||
    (joinDateFromApi ? joinDateFromApi : (currentUser?.created_at || ''));

  const [formData, setFormData] = useState({
    name: student?.name || currentUser?.username || '',
    nickname: student?.nickname || '',
    grade: student?.grade || '',
    quote: student?.quote || '',
    photo_url: student?.photo_url || (currentUser?.username ? `https://images.websim.com/avatar/${currentUser.username}` : ''),
    best_project_id: student?.best_project_id || '',
    best_project_title: student?.best_project_title || '',
    project_grade: student?.project_grade || 'A',
    join_date: initialJoinDate
  });
  const [errors, setErrors] = useState({});
  const [determinedGrade, setDeterminedGrade] = useState('');

  useEffect(() => {
    if (joinDateFromApi) {
      const grade = getGradeFromJoinDate(joinDateFromApi);
      setFormData(prev => ({
        ...prev,
        grade: grade || '',
        join_date: joinDateFromApi
      }));
      setDeterminedGrade(grade);
    } else if (currentUser && !student) {
      const grade = getGradeFromJoinDate(currentUser.created_at);
      setFormData(prev => ({
        ...prev,
        grade: grade || '',
        join_date: currentUser.created_at
      }));
      setDeterminedGrade(grade);
    }
    if (student && student.grade) {
      setDeterminedGrade(student.grade);
    }
  }, [joinDateFromApi, currentUser, student]);

  useEffect(() => {
    if (!formData.grade && joinDateFromApi) {
      const grade = getGradeFromJoinDate(joinDateFromApi);
      setFormData(prev => ({
        ...prev,
        grade: grade || '',
        join_date: joinDateFromApi
      }));
      setDeterminedGrade(grade);
    }
  }, [formData.grade, joinDateFromApi]);

  const handleInputChange = (field, value) => {
    setFormData(prev => ({
      ...prev,
      [field]: value
    }));
    if (errors[field]) {
      setErrors(prev => ({
        ...prev,
        [field]: null
      }));
    }
  };

  const handleProjectSelect = (project) => {
    setFormData(prev => ({
      ...prev,
      best_project_id: project.project.id,
      best_project_title: project.project.title
    }));
  };

  const validateForm = () => {
    const newErrors = {};
    if (!formData.name.trim()) {
      newErrors.name = 'Name is required';
    }
    if (!formData.grade) {
      newErrors.grade = 'Unable to determine grade from join date.';
    }
    if (!formData.quote.trim()) {
      newErrors.quote = 'Quote is required';
    } else if (formData.quote.length > 50) {
      newErrors.quote = 'Quote must be 50 characters or less';
    }
    if (!formData.photo_url) {
      newErrors.photo = 'Photo is required';
    }
    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleSave = async () => {
    if (!validateForm()) return;
    try {
      if (isShowcase) {
        const showcaseData = {
          project_id: formData.best_project_id,
          project_title: formData.best_project_title,
          project_description: formData.quote, 
          project_thumbnail: `https://screenshots.websim.com/projects/${formData.best_project_id}`,
          creator_username: currentUser.username,
          page: slot?.page ?? student?.page,
          slot: slot?.slot ?? student?.slot,
          section: getSectionName(slot?.page ?? student?.page)
        };
        if (student) {
          await retryOperation(async () => {
            return await room.collection('showcase').upsert({
              id: student.id,
              ...showcaseData
            });
          }, 2, 1000, 5000);
        } else {
          await retryOperation(async () => {
            return await room.collection('showcase').upsert(showcaseData);
          }, 2, 1000, 5000);
        }
      } else {
        const studentData = {
          ...formData,
          page: slot?.page ?? student?.page,
          slot: slot?.slot ?? student?.slot
        };
        if (student) {
          await retryOperation(async () => {
            return await room.collection('student').upsert({
              id: student.id,
              ...studentData
            });
          }, 2, 1000, 5000);
        } else {
          await retryOperation(async () => {
            return await room.collection('student').upsert(studentData);
          }, 2, 1000, 5000);
        }
      }
      onSave(formData);
    } catch (error) {
      console.error('Error saving entry:', error);
      showNotification?.('Failed to save entry. Please try again.', 'error');
    }
  };

  const handleDelete = async () => {
    if (!student) return;
    if (window.confirm('Are you sure you want to remove this entry?')) {
      try {
        if (isShowcase) {
          await retryOperation(async () => {
            return await room.collection('showcase').delete(student.id);
          }, 2, 1000, 5000);
        } else {
          await retryOperation(async () => {
            return await room.collection('student').delete(student.id);
          }, 2, 1000, 5000);
        }
        onDelete(student);
      } catch (error) {
        console.error('Error deleting entry:', error);
        showNotification?.('Failed to delete entry. Please try again.', 'error');
      }
    }
  };

  function getSectionName(pageNum) {
    if (pageNum >= 38 && pageNum <= 40) return 'Science Fair';
    if (pageNum >= 41 && pageNum <= 43) return 'Competitions';
    if (pageNum >= 44 && pageNum <= 45) return 'Computer Science';
    return '';
  }

  function isoToDate(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    return d.toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' });
  }

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2 className="modal-title">
            {student ? 'Edit Entry' : 'Add Entry'}
          </h2>
          <button className="close-btn" onClick={onClose}>×</button>
        </div>
        <div style={{
          margin: '0 0 18px 0',
          background: '#f8fafb',
          padding: '0.8em 1.2em',
          borderRadius: 9,
          borderLeft: '4px solid #1e3a8a',
          color: '#2d3748',
          fontSize: '0.95em',
        }}>
          <span>
            Your Websim join date:{' '}
            <b>
              {formData.join_date ? isoToDate(formData.join_date) : 'Unknown'}
            </b>
            {determinedGrade && (
              <span style={{ marginLeft: 14, color: '#1E3A8A' }}>
                (Classified as <b>{determinedGrade}</b>)
              </span>
            )}
            {determinedGrade && (
              <button
                className="transport-btn"
                onClick={() => {
                  onClose();
                  onJumpToSection();
                }}
              >
                Go to {determinedGrade} Section
              </button>
            )}
            {!determinedGrade && (
              <span style={{ marginLeft: 14, color: '#d69e2e' }}>
                Unable to determine grade
              </span>
            )}
          </span>
        </div>
        <div className="form-group">
          <label className="form-label">Username</label>
          <input
            type="text"
            className="form-input"
            value={formData.name}
            onChange={(e) => handleInputChange('name', e.target.value)}
            disabled={true}
          />
        </div>
        <div className="form-group">
          <label className="form-label">Nickname (optional)</label>
          <input
            type="text"
            className="form-input"
            value={formData.nickname}
            onChange={(e) => handleInputChange('nickname', e.target.value)}
            maxLength="25"
          />
        </div>
        <div className="form-group">
          <label className="form-label">Grade Classification</label>
          <input
            type="text"
            className="form-input"
            value={formData.grade}
            disabled={true}
          />
          {errors.grade && <div className="error" style={{ color: "#e53e3e" }}>{errors.grade}</div>}
        </div>
        <div className="form-group">
          <label className="form-label">Best Project</label>
          <div style={{ maxHeight: '150px', overflowY: 'auto', border: '1px solid var(--border)', borderRadius: '8px' }}>
            {userProjects.length === 0 && (
              <div style={{ color: "#6B7280", fontStyle: 'italic', padding: '8px' }}>
                No Websim projects found.
              </div>
            )}
            {userProjects.map((project) => (
              <div
                key={project.project.id}
                onClick={() => handleProjectSelect(project)}
                style={{
                  padding: '0.5rem',
                  cursor: 'pointer',
                  borderBottom: '1px solid var(--border)',
                  background: formData.best_project_id === project.project.id ? 'var(--background)' : 'white'
                }}
              >
                <strong>{project.project.title}</strong>
                <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                  {project.project.description}
                </div>
              </div>
            ))}
          </div>
        </div>
        <div className="form-group">
          <label className="form-label">Project Grade</label>
          <select
            className="form-input"
            value={formData.project_grade}
            onChange={(e) => handleInputChange('project_grade', e.target.value)}
          >
            <option value="A">A</option>
            <option value="B">B</option>
            <option value="C">C</option>
            <option value="D">D</option>
            <option value="F">F</option>
          </select>
        </div>
        <div className="form-group">
          <label className="form-label">{isShowcase ? 'Project Description' : 'Yearbook Quote'}</label>
          <textarea
            className="form-input"
            value={formData.quote}
            onChange={(e) => handleInputChange('quote', e.target.value)}
            maxLength={isShowcase ? "200" : "50"}
            rows={isShowcase ? "3" : "2"}
            placeholder={isShowcase ? "Describe your project..." : "Your yearbook quote..."}
          />
          <div className={`character-counter ${formData.quote.length > (isShowcase ? 180 : 45) ? 'warning' : ''}`}>
            {formData.quote.length}/{isShowcase ? "200" : "50"}
          </div>
          {errors.quote && <div className="error" style={{ color: "#e53e3e" }}>{errors.quote}</div>}
        </div>
        <div className="form-actions">
          {student && (
            <button className="btn btn-secondary" onClick={handleDelete}>
              Delete
            </button>
          )}
          <button className="btn btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <button className="btn btn-primary" onClick={handleSave}>
            {student ? 'Update' : 'Add'} Entry
          </button>
        </div>
      </div>
    </div>
  );
}

function ShowcaseModal({
  showcase,
  slot,
  userProjects,
  currentUser,
  onClose,
  onSave,
  onDelete
}) {
  const [formData, setFormData] = useState({
    best_project_id: showcase?.project_id || '',
    best_project_title: showcase?.project_title || '',
    project_description: showcase?.project_description || ''
  });
  const [errors, setErrors] = useState({});

  const handleProjectSelect = (project) => {
    setFormData(prev => ({
      ...prev,
      best_project_id: project.project.id,
      best_project_title: project.project.title,
      project_description: project.project.description || ''
    }));
  };

  const validateForm = () => {
    const newErrors = {};
    if (!formData.best_project_id) {
      newErrors.project = 'Please select a project';
    }
    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleSave = async () => {
    if (!validateForm()) return;
    try {
      const showcaseData = {
        project_id: formData.best_project_id,
        project_title: formData.best_project_title,
        project_description: formData.project_description,
        project_thumbnail: `https://screenshots.websim.com/projects/${formData.best_project_id}`,
        creator_username: currentUser.username,
        page: slot?.page ?? showcase?.page,
        slot: slot?.slot ?? showcase?.slot,
        section: getSectionName(slot?.page ?? showcase?.page)
      };
      if (showcase) {
        await retryOperation(async () => {
          return await room.collection('showcase').upsert({
            id: showcase.id,
            ...showcaseData
          });
        }, 2, 1000, 5000);
      } else {
        await retryOperation(async () => {
          return await room.collection('showcase').upsert(showcaseData);
        }, 2, 1000, 5000);
      }
      onSave(formData);
    } catch (error) {
      console.error('Error saving showcase entry:', error);
    }
  };

  const handleDelete = async () => {
    if (!showcase) return;
    if (window.confirm('Are you sure you want to remove this showcase entry?')) {
      try {
        await retryOperation(async () => {
          return await room.collection('showcase').delete(showcase.id);
        }, 2, 1000, 5000);
        onDelete(showcase);
      } catch (error) {
        console.error('Error deleting showcase entry:', error);
      }
    }
  };

  function getSectionName(pageNum) {
    if (pageNum >= 38 && pageNum <= 40) return 'Science Fair';
    if (pageNum >= 41 && pageNum <= 43) return 'Competitions';
    if (pageNum >= 44 && pageNum <= 45) return 'Computer Science';
    return '';
  }

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2 className="modal-title">
            {showcase ? 'Edit Showcase Entry' : 'Add Project Showcase'}
          </h2>
          <button className="close-btn" onClick={onClose}>×</button>
        </div>
        
        <div className="form-group">
          <label className="form-label">Select Your Project</label>
          <div style={{ maxHeight: '400px', overflowY: 'auto', border: '1px solid var(--border)', borderRadius: '8px' }}>
            {userProjects.length === 0 && (
              <div style={{ color: "#6B7280", fontStyle: 'italic', padding: '8px' }}>
                No Websim projects found.
              </div>
            )}
            {userProjects.map((project) => (
              <div
                key={project.project.id}
                onClick={() => handleProjectSelect(project)}
                style={{
                  padding: '0.8rem',
                  cursor: 'pointer',
                  borderBottom: '1px solid var(--border)',
                  background: formData.best_project_id === project.project.id ? 'var(--background)' : 'white'
                }}
              >
                <strong>{project.project.title}</strong>
                <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                  {project.project.description}
                </div>
              </div>
            ))}
          </div>
          {errors.project && <div className="error" style={{ color: "#e53e3e" }}>{errors.project}</div>}
        </div>

        <div className="form-group">
          <label className="form-label">Project Description</label>
          <textarea
            className="form-input"
            value={formData.project_description}
            onChange={(e) => setFormData(prev => ({...prev, project_description: e.target.value}))}
            maxLength="200"
            rows="3"
            placeholder="Describe your project..."
          />
          <div className={`character-counter ${formData.project_description.length > 180 ? 'warning' : ''}`}>
            {formData.project_description.length}/200
          </div>
          {errors.description && <div className="error" style={{ color: "#e53e3e" }}>{errors.description}</div>}
        </div>

        <div className="form-actions">
          {showcase && (
            <button className="btn btn-secondary" onClick={handleDelete}>
              Delete
            </button>
          )}
          <button className="btn btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <button className="btn btn-primary" onClick={handleSave}>
            {showcase ? 'Update' : 'Add'} Showcase
          </button>
        </div>
      </div>
    </div>
  );
}

const root = createRoot(document.getElementById('root'));
root.render(<App />);