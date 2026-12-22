-- find_student looks a student up
CREATE OR REPLACE PROCEDURE find_student(p_id uuid)
LANGUAGE sql AS $$ SELECT * FROM students WHERE id = p_id $$;
