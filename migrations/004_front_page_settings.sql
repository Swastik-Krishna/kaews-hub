CREATE TABLE front_page_settings (
  id INTEGER PRIMARY KEY CHECK(id=1),
  tagline TEXT NOT NULL
);

INSERT INTO front_page_settings (id,tagline) VALUES (1,'Pause for a Cause');

CREATE TABLE front_page_leaders (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  designation TEXT,
  description TEXT NOT NULL,
  photo BLOB,
  photo_mime TEXT
);

INSERT INTO front_page_leaders(id,name,designation,description) VALUES
  (1,'Dr. Achyuta Samanta','Founder, KIIT & KISS',
    'Dr. Achyuta Samanta, the founder of KIIT University, is a visionary educationalist and philanthropist. His dedication transformed KIIT into a premier institution, providing quality education to thousands. Dr. Samanta also founded Kalinga Institute of Social Sciences (KISS), offering free education and support to tribal children, fostering social empowerment.'),
  (2,'Dr. Shyam Sundar Behura',NULL,
    'Dr. Shyam Sundar Behura, Deputy Director of Student Services at KIIT University, is dedicated to student welfare and development. He oversees various student-centric initiatives, ensuring a supportive and vibrant campus life. His efforts significantly enhance the overall educational experience and well-being of KIIT''s diverse student community.'),
  (3,'Prof. Saranjit Singh','Vice Chancellor, KIIT',
    'Professor Saranjit Singh, the Vice Chancellor of KIIT University, is a distinguished academic leader. With a rich background in education and research, he drives the university''s vision of innovation and excellence. His leadership fosters a dynamic learning environment, emphasizing academic rigor, inclusivity, and global engagement for students and faculty alike.');

CREATE TABLE front_page_social (
  id INTEGER PRIMARY KEY,
  handle TEXT NOT NULL UNIQUE COLLATE NOCASE,
  platform TEXT CHECK(platform IN ('instagram')),
  url TEXT,
  CHECK((platform IS NULL AND url IS NULL) OR (platform IS NOT NULL AND url IS NOT NULL))
);

INSERT INTO front_page_social(id,handle) VALUES
  (1,'@kiitaews'),(2,'@kiituniversity'),(3,'@ksac_kiit');
