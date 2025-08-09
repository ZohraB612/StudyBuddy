-- StudyBuddy Seed Data
-- This file contains sample data for testing the StudyBuddy application

-- Insert sample auth user first (required for foreign key constraint)
INSERT INTO auth.users (
    id,
    instance_id,
    aud,
    role,
    email,
    encrypted_password,
    email_confirmed_at,
    created_at,
    updated_at,
    email_change_sent_at,
    raw_app_meta_data,
    raw_user_meta_data,
    is_super_admin,
    confirmation_token,
    email_change
) VALUES (
    '00000000-0000-0000-0000-000000000001',
    '00000000-0000-0000-0000-000000000000',
    'authenticated',
    'authenticated',
    'demo@studybuddy.com',
    '$2a$10$dummyencryptedpassword',
    NOW(),
    NOW(),
    NOW(),
    NOW(),
    '{}',
    '{}',
    false,
    '',
    ''
);

-- Insert sample user profile
INSERT INTO profiles (id, display_name) VALUES 
('00000000-0000-0000-0000-000000000001', 'Demo User');

-- No sample modules - users will create their own through the application
-- All data will be created dynamically by users uploading slides and creating modules

-- Note: This seed data is for development/testing purposes only
-- In production, users will create their own data through the application