import React, { useState, useEffect, useRef } from 'react';
import ReactDOM from 'react-dom/client';

const { database } = websimDatabaseExports;

function YearbookApp() {
  const [currentUser, setCurrentUser] = useState(null);
  const [username, setUsername] = useState('');
  const [message, setMessage] = useState('');
  const [color, setColor] = useState('#000000');
  const [font, setFont] = useState('Arial');
  const [size, setSize] = useState(20);
  const [rotation, setRotation] = useState(0);
  const [autographs, setAutographs] = useState([]);
  const [showControls, setShowControls] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [successMessage, setSuccessMessage] = useState('');
  const [editingAutograph, setEditingAutograph] = useState(null);
  const [editPosition, setEditPosition] = useState({ x: 0, y: 0 });
  const [dragData, setDragData] = useState(null);

  const yearbook = useRef(null);
  const autographsCollection = database.collection('autographs');

  useEffect(() => {
    const loadAutographs = async () => {
      try {
        setLoading(true);
        const autographsData = await autographsCollection.getAll();
        setAutographs(autographsData);
      } catch (err) {
        console.error('Error loading autographs:', err);
        setError('Failed to load autographs. Please refresh the page.');
      } finally {
        setLoading(false);
      }
    };

    loadAutographs();

    const unsubscribe = autographsCollection.onSnapshot(snapshot => {
      setAutographs(snapshot);
    }, err => {
      console.error('Snapshot error:', err);
    });

    return () => {
      if (unsubscribe) unsubscribe();
    };
  }, []);

  const addAutograph = async (autograph) => {
    return await autographsCollection.add(autograph);
  };

  const updateAutograph = async (id, updatedData) => {
    return await autographsCollection.doc(id).update(updatedData);
  };

  const deleteAutograph = async (id) => {
    return await autographsCollection.doc(id).delete();
  };

  const handleLogin = (e) => {
    e.preventDefault();
    if (username.trim()) {
      setCurrentUser({ username: username.trim() });
      setUsername('');
      setError('');
    } else {
      setError('Please enter a username');
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();

    if (!message.trim()) {
      setError('Please write a message before submitting');
      return;
    }

    setError('');
    setLoading(true);

    try {
      let currentX = 0;
      let currentY = 0;

      if (editingAutograph) {
        currentX = editingAutograph.x;
        currentY = editingAutograph.y;
      } else {
        const pageWidth = yearbook.current.offsetWidth;
        const pageHeight = yearbook.current.offsetHeight;
        currentX = Math.random() * (pageWidth - 100) + 50;
        currentY = Math.random() * (pageHeight - 100) + 50;
      }

      const newAutograph = {
        username: currentUser.username,
        message,
        color,
        font,
        size,
        x: currentX,
        y: currentY,
        rotation: rotation,
        timestamp: Date.now()
      };

      if (editingAutograph) {
        await updateAutograph(editingAutograph.id, newAutograph);
        setSuccessMessage('Autograph updated successfully!');
      } else {
        await addAutograph(newAutograph);
        setSuccessMessage('Autograph added successfully!');
      }

      setTimeout(() => setSuccessMessage(''), 3000);
      setMessage('');
      setEditingAutograph(null);
    } catch (err) {
      console.error('Error saving autograph:', err);
      setError('Failed to save your autograph. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const handleDeleteAutograph = async () => {
    if (!editingAutograph) return;

    try {
      setLoading(true);
      await deleteAutograph(editingAutograph.id);
      setEditingAutograph(null);
      setSuccessMessage('Autograph deleted successfully!');
      setTimeout(() => setSuccessMessage(''), 3000);
    } catch (err) {
      console.error('Error deleting autograph:', err);
      setError('Failed to delete autograph. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const handleAutographClick = (e, autograph) => {
    e.stopPropagation();
    if (!currentUser) {
      setShowControls(true);
      return;
    }

    if (currentUser.username === autograph.username || currentUser.username === 'Quhope') {
      const rect = e.currentTarget.getBoundingClientRect();
      setEditPosition({
        x: e.clientX,
        y: e.clientY
      });

      setEditingAutograph({
        ...autograph,
        editMessage: autograph.message,
        editColor: autograph.color,
        editSize: autograph.size,
        editFont: autograph.font,
        editRotation: autograph.rotation || 0
      });
    }
  };

  const startDrag = (e) => {
    if (!currentUser) return;

    const target = e.currentTarget;
    const autographId = target.key;

    if (!autographId) return;

    const autograph = autographs.find(a => a.id === autographId || a.timestamp === autographId);

    if (autograph && (currentUser.username === autograph.username || currentUser.username === 'Quhope')) {
      setDragData({
        autograph,
        startX: e.clientX,
        startY: e.clientY,
        origX: autograph.x,
        origY: autograph.y
      });

      document.addEventListener('mousemove', handleDrag);
      document.addEventListener('mouseup', stopDrag);
    }
  };

  const handleDrag = (e) => {
    if (!dragData) return;

    const dx = e.clientX - dragData.startX;
    const dy = e.clientY - dragData.startY;

    const updatedX = dragData.origX + dx;
    const updatedY = dragData.origY + dy;

    setAutographs(prev => {
      return prev.map(a => {
        if ((a.id && a.id === dragData.autograph.id) || 
            (a.timestamp && a.timestamp === dragData.autograph.timestamp)) {
          return { ...a, x: updatedX, y: updatedY };
        }
        return a;
      });
    });
  };

  const stopDrag = async (e) => {
    document.removeEventListener('mousemove', handleDrag);
    document.removeEventListener('mouseup', stopDrag);

    if (!dragData) return;

    const dx = e.clientX - dragData.startX;
    const dy = e.clientY - dragData.startY;

    const updatedX = dragData.origX + dx;
    const updatedY = dragData.origY + dy;

    try {
      await updateAutograph(dragData.autograph.id, {
        ...dragData.autograph,
        x: updatedX,
        y: updatedY
      });
    } catch (err) {
      console.error('Error updating position:', err);
      setError('Failed to update position. Please try again.');
    } finally {
      setDragData(null);
    }
  };

  const renderAutographs = () => {
    return autographs.map((autograph) => {
      const style = {
        position: 'absolute',
        left: `${autograph.x}px`,
        top: `${autograph.y}px`,
        color: autograph.color || '#000000',
        fontFamily: autograph.font || 'Arial',
        fontSize: `${autograph.size || 16}px`,
        transform: `rotate(${autograph.rotation || 0}deg)`,
        cursor: 'pointer',
        zIndex: 2,
        maxWidth: '200px',
        wordWrap: 'break-word',
        userSelect: 'none'
      };

      return (
        <div 
          key={autograph.id || autograph.timestamp} 
          className="autograph"
          style={style}
          onClick={(e) => handleAutographClick(e, autograph)}
          onMouseDown={startDrag}
        >
          <div className="autograph-username">{autograph.username}</div>
          <div className="autograph-message">{autograph.message}</div>
        </div>
      );
    });
  };

  const handleYearbookClick = (e) => {
    if (editingAutograph) {
      setEditingAutograph(null);
    }
  };

  return (
    <div className="container">
      <button 
        className="toggle-controls" 
        onClick={() => setShowControls(!showControls)}
      >
        {showControls ? '✕' : '✎'}
      </button>

      <div className={`controls ${showControls ? '' : 'hidden'}`}>
        {!currentUser ? (
          <div className="login-section">
            <h3>Sign your name to leave an autograph</h3>
            <form onSubmit={handleLogin}>
              <div className="input-group">
                <label htmlFor="username">Your Name:</label>
                <input 
                  type="text" 
                  id="username" 
                  value={username} 
                  onChange={(e) => setUsername(e.target.value)} 
                  placeholder="Enter your name"
                />
              </div>
              <button type="submit" disabled={loading}>Sign In</button>
            </form>
          </div>
        ) : (
          <div className="autograph-form">
            <h3>Add your autograph, {currentUser.username}!</h3>
            <form onSubmit={handleSubmit}>
              <div className="input-group">
                <label htmlFor="message">Your Message:</label>
                <textarea 
                  id="message" 
                  value={message} 
                  onChange={(e) => setMessage(e.target.value)} 
                  placeholder="Write your autograph message"
                  rows="3"
                />
              </div>

              <div className="input-group">
                <label htmlFor="color">Text Color:</label>
                <input 
                  type="color" 
                  id="color" 
                  value={color} 
                  onChange={(e) => setColor(e.target.value)} 
                />
              </div>

              <div className="input-group">
                <label htmlFor="font">Font:</label>
                <select 
                  id="font" 
                  value={font} 
                  onChange={(e) => setFont(e.target.value)}
                >
                  <option value="Arial">Arial</option>
                  <option value="Times New Roman">Times New Roman</option>
                  <option value="Comic Sans MS">Comic Sans MS</option>
                  <option value="Pacifico">Pacifico</option>
                  <option value="Courier New">Courier New</option>
                </select>
              </div>

              <div className="input-group">
                <label htmlFor="size">Size:</label>
                <input 
                  type="range" 
                  id="size" 
                  min="12" 
                  max="48" 
                  value={size} 
                  onChange={(e) => setSize(parseInt(e.target.value))} 
                />
                <span>{size}px</span>
              </div>

              <div className="input-group">
                <label htmlFor="rotation">Rotation:</label>
                <input 
                  type="range" 
                  id="rotation" 
                  min="-45" 
                  max="45" 
                  value={rotation} 
                  onChange={(e) => setRotation(parseInt(e.target.value))} 
                />
                <span>{rotation}°</span>
              </div>

              <button type="submit" disabled={loading}>
                {loading ? 'Saving...' : editingAutograph ? 'Update Autograph' : 'Add Autograph'}
              </button>

              <button 
                type="button" 
                onClick={() => setCurrentUser(null)}
                style={{ background: '#666' }}
              >
                Sign Out
              </button>
            </form>
          </div>
        )}

        {error && <div className="error-message">{error}</div>}
        {successMessage && <div className="success-message">{successMessage}</div>}
      </div>

      <div className="yearbook" ref={yearbook} onClick={handleYearbookClick}>
        <div className="yearbook-inner">
          <div className="title">
            <h1>2024 Yearbook</h1>
            <h2>Sign and share your memories!</h2>
          </div>
          {renderAutographs()}
        </div>
      </div>

      {editingAutograph && (
        <div 
          className="edit-form" 
          style={{
            left: `${editPosition.x}px`,
            top: `${editPosition.y}px`
          }}
        >
          <h4>Edit Autograph</h4>
          <div className="input-group">
            <label>Message:</label>
            <textarea 
              value={editingAutograph.editMessage || editingAutograph.message} 
              onChange={(e) => setEditingAutograph({...editingAutograph, editMessage: e.target.value})}
              rows="3"
            />
          </div>

          <div className="input-group">
            <label>Color:</label>
            <input 
              type="color" 
              value={editingAutograph.editColor || editingAutograph.color} 
              onChange={(e) => setEditingAutograph({...editingAutograph, editColor: e.target.value})}
            />
          </div>

          <div className="input-group">
            <label>Size:</label>
            <input 
              type="range" 
              min="12" 
              max="48" 
              value={editingAutograph.editSize || editingAutograph.size} 
              onChange={(e) => setEditingAutograph({...editingAutograph, editSize: parseInt(e.target.value)})}
            />
          </div>

          <div className="input-group">
            <label>Rotation:</label>
            <input 
              type="range" 
              min="-45" 
              max="45" 
              value={editingAutograph.editRotation || editingAutograph.rotation || 0} 
              onChange={(e) => setEditingAutograph({...editingAutograph, editRotation: parseInt(e.target.value)})}
            />
          </div>

          <div style={{ display: 'flex', gap: '10px', marginTop: '10px' }}>
            <button 
              onClick={() => {
                setMessage(editingAutograph.editMessage || editingAutograph.message);
                setColor(editingAutograph.editColor || editingAutograph.color);
                setSize(editingAutograph.editSize || editingAutograph.size);
                setRotation(editingAutograph.editRotation || editingAutograph.rotation || 0);
                setFont(editingAutograph.editFont || editingAutograph.font);
                handleSubmit({ preventDefault: () => {} });
              }}
            >
              Save
            </button>

            <button 
              onClick={handleDeleteAutograph}
              style={{ background: '#d32f2f' }}
            >
              Delete
            </button>

            <button 
              onClick={() => setEditingAutograph(null)}
              style={{ background: '#666' }}
            >
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

const root = ReactDOM.createRoot(document.getElementById('app'));
root.render(<YearbookApp />);