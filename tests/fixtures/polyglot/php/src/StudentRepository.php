<?php
class StudentRepository
{
    public function search(array $plan): array
    {
        return $this->db->search($plan);
    }
}
